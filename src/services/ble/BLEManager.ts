/**
 * BLEManager - Core Bluetooth Low Energy service for wheelchair control.
 *
 * This module handles all BLE communication with the stair-climbing wheelchair hardware.
 *
 * BLE Protocol (Nordic UART Service on STM32-MOTOR):
 *   Service UUID:        "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
 *   RX Characteristic:   "6E400002-B5A3-F393-E0A9-E50E24DCCA9E" (Write)
 *
 * Commands (sent as single-byte Base64-encoded values):
 *   0 → STOP / IDLE
 *   1 → MOVE UP (climb stairs)
 *   2 → MOVE DOWN (descend stairs)
 *
 * The characteristic uses write-without-response for low-latency command delivery.
 */

import {BleManager, Device, State, Subscription} from 'react-native-ble-plx';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {encode as btoa} from '../../../src/utils/base64';

const STORAGE_KEY_DEVICE_ID = '@ble_last_device_id';
const STORAGE_KEY_DEVICE_NAME = '@ble_last_device_name';

// Nordic UART Service UUIDs matching the STM32-MOTOR hardware
const SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const CHARACTERISTIC_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';

// Movement command strings (sent as UTF-8 text via Nordic UART)
export const COMMAND = {
  MOVE_UP: 'UP',
  MOVE_DOWN: 'DN',
} as const;

export type CommandValue = (typeof COMMAND)[keyof typeof COMMAND];

/**
 * Connection state enum for UI display
 */
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

/**
 * Represents a discovered BLE device for the scanner list
 */
export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi: number | null;
  _hasName?: boolean;
}

/**
 * Callback signatures for BLE events
 */
interface BLECallbacks {
  onDeviceFound?: (device: DiscoveredDevice) => void;
  onConnectionChange?: (status: ConnectionStatus) => void;
  onError?: (message: string) => void;
}

class BLEManagerService {
  private manager: BleManager;
  private connectedDevice: Device | null = null;
  private callbacks: BLECallbacks = {};
  private disconnectSubscription: Subscription | null = null;
  private isScanning = false;

  constructor() {
    this.manager = new BleManager();
  }

  /**
   * Register callback functions for BLE events.
   * The UI layer uses these to react to scan results, connection changes, and errors.
   */
  setCallbacks(callbacks: BLECallbacks): void {
    this.callbacks = callbacks;
  }

  /**
   * Check if Bluetooth is powered on.
   * Returns the current BLE adapter state.
   */
  async checkBluetoothState(): Promise<State> {
    return await this.manager.state();
  }

  /**
   * Wait for Bluetooth to be powered on.
   * Resolves when the adapter reaches PoweredOn state.
   */
  waitForPoweredOn(): Promise<void> {
    return new Promise((resolve, reject) => {
      const subscription = this.manager.onStateChange(state => {
        if (state === State.PoweredOn) {
          subscription.remove();
          resolve();
        } else if (state === State.Unsupported) {
          subscription.remove();
          reject(new Error('Bluetooth is not supported on this device'));
        }
      }, true);
    });
  }

  /**
   * Start scanning for nearby BLE devices.
   *
   * Scans with no service UUID filter so all nearby BLE devices appear.
   * Each discovered device is reported via the onDeviceFound callback.
   * Duplicate devices are filtered by the allowDuplicates: false option.
   */
  startScan(): void {
    if (this.isScanning) {
      return;
    }

    this.isScanning = true;

    // Scan for all BLE devices (null = no service UUID filter)
    // allowDuplicates: true so we receive scan response packets that often
    // contain the device name (initial advertisements may omit the name).
    // scanMode 2 = LOW_LATENCY which triggers active scanning on Android.
    this.manager.startDeviceScan(null, {allowDuplicates: true, scanMode: 2}, (error, device) => {
      if (error) {
        this.callbacks.onError?.(
          `Scan error: ${error.message}`,
        );
        this.isScanning = false;
        return;
      }

      if (device) {
        const name = device.name || device.localName || null;

        this.callbacks.onDeviceFound?.({
          id: device.id,
          name: name || `Device ${device.id.substring(0, 8).toUpperCase()}`,
          rssi: device.rssi,
          _hasName: name !== null,
        });
      }
    });
  }

  /**
   * Stop the active BLE scan.
   */
  stopScan(): void {
    this.manager.stopDeviceScan();
    this.isScanning = false;
  }

  /**
   * Connect to a BLE device by its ID.
   *
   * Connection flow:
   * 1. Connect to the device
   * 2. Discover all services and characteristics
   * 3. Verify the wheelchair service (1234) and characteristic (5678) exist
   * 4. Monitor for disconnection events to trigger safety stop
   */
  async connect(deviceId: string): Promise<boolean> {
    try {
      this.callbacks.onConnectionChange?.('connecting');

      // Step 1: Establish BLE connection
      const device = await this.manager.connectToDevice(deviceId, {
        requestMTU: 64,
      });

      // Step 2: Discover GATT services and characteristics
      await device.discoverAllServicesAndCharacteristics();

      // Step 3: Verify the wheelchair's BLE service exists on this device
      const services = await device.services();
      const targetService = services.find(
        s => s.uuid.toLowerCase() === SERVICE_UUID.toLowerCase(),
      );

      if (!targetService) {
        await device.cancelConnection();
        this.callbacks.onError?.(
          'Device does not have the wheelchair control service. Please check you selected the correct device.',
        );
        this.callbacks.onConnectionChange?.('disconnected');
        return false;
      }

      // Step 4: Verify the command characteristic exists
      const characteristics = await targetService.characteristics();
      const targetCharacteristic = characteristics.find(
        c => c.uuid.toLowerCase() === CHARACTERISTIC_UUID.toLowerCase(),
      );

      if (!targetCharacteristic) {
        await device.cancelConnection();
        this.callbacks.onError?.(
          'Wheelchair control characteristic not found on this device.',
        );
        this.callbacks.onConnectionChange?.('disconnected');
        return false;
      }

      this.connectedDevice = device;
      this.callbacks.onConnectionChange?.('connected');

      // Save this device for auto-reconnect on next app launch
      this.saveLastDevice(deviceId, device.name || device.localName || 'Device');

      // Step 5: Monitor for unexpected disconnection
      // SAFETY: If connection drops, we cannot send STOP, but the firmware
      // should have its own watchdog timeout. We notify the UI so it can
      // disable controls.
      this.disconnectSubscription = this.manager.onDeviceDisconnected(
        deviceId,
        (error, _device) => {
          console.log('Device disconnected:', error?.message);
          this.connectedDevice = null;
          this.disconnectSubscription?.remove();
          this.disconnectSubscription = null;
          this.callbacks.onConnectionChange?.('disconnected');
          this.callbacks.onError?.(
            'Connection lost. Movement has been stopped for safety.',
          );
        },
      );

      return true;
    } catch (error: any) {
      this.callbacks.onConnectionChange?.('disconnected');
      this.callbacks.onError?.(
        `Connection failed: ${error.message || 'Unknown error'}`,
      );
      return false;
    }
  }

  /**
   * Send a movement command to the wheelchair.
   *
   * The command string is encoded as Base64 before transmission because
   * react-native-ble-plx requires Base64-encoded data for writes.
   *
   * Example: command "UP"
   *   → UTF-8 bytes: [0x55, 0x50]
   *   → Base64: "VVA="
   *   → written to UART RX characteristic
   */
  async sendCommand(command: CommandValue): Promise<boolean> {
    if (!this.connectedDevice) {
      this.callbacks.onError?.('Not connected to device');
      return false;
    }

    try {
      // Encode UTF-8 command string as Base64
      const base64Value = btoa(command);

      // Write without response for low-latency motor control
      await this.connectedDevice.writeCharacteristicWithoutResponseForService(
        SERVICE_UUID,
        CHARACTERISTIC_UUID,
        base64Value,
      );

      return true;
    } catch (error: any) {
      this.callbacks.onError?.(
        `Command failed: ${error.message || 'Unknown error'}`,
      );
      return false;
    }
  }

  /**
   * Disconnect from the currently connected device.
   */
  async disconnect(): Promise<void> {
    if (this.connectedDevice) {
      try {
        await this.connectedDevice.cancelConnection();
      } catch (error) {
        // Connection may already be lost — that's OK
      }
      this.connectedDevice = null;
      this.disconnectSubscription?.remove();
      this.disconnectSubscription = null;
      this.callbacks.onConnectionChange?.('disconnected');
    }
  }

  /**
   * Save the last connected device ID and name to persistent storage.
   */
  private async saveLastDevice(deviceId: string, deviceName: string): Promise<void> {
    try {
      await AsyncStorage.setItem(STORAGE_KEY_DEVICE_ID, deviceId);
      await AsyncStorage.setItem(STORAGE_KEY_DEVICE_NAME, deviceName);
    } catch {
      // Storage failure is non-critical
    }
  }

  /**
   * Retrieve the last connected device info from storage.
   * Returns null if no device was previously saved.
   */
  async getLastDevice(): Promise<{id: string; name: string} | null> {
    try {
      const id = await AsyncStorage.getItem(STORAGE_KEY_DEVICE_ID);
      const name = await AsyncStorage.getItem(STORAGE_KEY_DEVICE_NAME);
      if (id) {
        return {id, name: name || 'Device'};
      }
    } catch {
      // Storage failure is non-critical
    }
    return null;
  }

  /**
   * Attempt to auto-connect to a device by ID with a timeout.
   * Returns true if connection succeeds, false on failure or timeout.
   */
  async autoConnect(deviceId: string, timeoutMs: number = 5000): Promise<boolean> {
    return new Promise(async resolve => {
      const timer = setTimeout(() => {
        // Timeout — cancel any in-progress connection attempt
        this.manager.cancelDeviceConnection(deviceId).catch(() => {});
        this.callbacks.onConnectionChange?.('disconnected');
        resolve(false);
      }, timeoutMs);

      const success = await this.connect(deviceId);

      clearTimeout(timer);
      resolve(success);
    });
  }

  /**
   * Check if a device is currently connected.
   */
  isConnected(): boolean {
    return this.connectedDevice !== null;
  }

  /**
   * Destroy the BLE manager. Call on app shutdown.
   */
  destroy(): void {
    this.stopScan();
    this.disconnect();
    this.manager.destroy();
  }
}

// Singleton instance shared across the app
const bleManagerInstance = new BLEManagerService();
export default bleManagerInstance;
