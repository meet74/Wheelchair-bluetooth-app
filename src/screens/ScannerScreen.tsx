/**
 * ScannerScreen - BLE Device Discovery and Connection Screen
 *
 * This screen handles:
 * 1. Requesting Bluetooth permissions (platform-specific)
 * 2. Scanning for nearby BLE devices
 * 3. Displaying discovered devices with name, ID, and signal strength
 * 4. Connecting to a selected device
 * 5. Navigating to the ControlScreen once connected
 *
 * The scanning process uses react-native-ble-plx's startDeviceScan which
 * returns each discovered device via callback. Devices are deduplicated
 * by their unique ID and displayed in a scrollable list.
 */

import React, {useState, useEffect, useCallback, useRef} from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
} from 'react-native';
import bleManager, {
  ConnectionStatus,
  DiscoveredDevice,
} from '../services/ble/BLEManager';
import {requestBLEPermissions} from '../utils/permissions';
import {State} from 'react-native-ble-plx';

interface ScannerScreenProps {
  onDeviceConnected: () => void;
  skipAutoConnect?: boolean;
}

/**
 * Returns a color based on RSSI signal strength.
 * Strong (> -50): green, Medium (-50 to -70): yellow, Weak (< -70): red
 */
const getSignalColor = (rssi: number | null): string => {
  if (rssi == null) {return '#555';}
  if (rssi > -50) {return '#00E676';}
  if (rssi > -70) {return '#FFD600';}
  return '#FF5252';
};

/**
 * Returns a label for signal strength.
 */
const getSignalLabel = (rssi: number | null): string => {
  if (rssi == null) {return 'N/A';}
  if (rssi > -50) {return 'Strong';}
  if (rssi > -70) {return 'Medium';}
  return 'Weak';
};

const ScannerScreen: React.FC<ScannerScreenProps> = ({onDeviceConnected, skipAutoConnect}) => {
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('disconnected');
  const [connectingDeviceId, setConnectingDeviceId] = useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [autoConnectName, setAutoConnectName] = useState<string | null>(null);

  // Use ref to accumulate devices without causing re-render loops
  const devicesRef = useRef<Map<string, DiscoveredDevice>>(new Map());

  // Timer for the 15 s auto-stop of a scan
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pulse animation for scan button
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (scanning) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.05,
            duration: 800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      pulse.start();
      return () => pulse.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [scanning, pulseAnim]);

  /**
   * Set up BLE manager callbacks for device discovery, connection status, and errors.
   */
  useEffect(() => {
    bleManager.setCallbacks({
      // Called for each BLE device discovered during scanning
      onDeviceFound: (device: DiscoveredDevice) => {
        const existing = devicesRef.current.get(device.id);
        // Don't overwrite a known name with "Unknown Device"
        if (existing && existing._hasName && !device._hasName) {
          device.name = existing.name;
          device._hasName = true;
        }
        devicesRef.current.set(device.id, device);
        setDevices(Array.from(devicesRef.current.values()));
      },
      // Called when connection state changes (connecting → connected → disconnected)
      onConnectionChange: (status: ConnectionStatus) => {
        setConnectionStatus(status);
        if (status === 'connected') {
          setConnectingDeviceId(null);
          onDeviceConnected();
        }
        if (status === 'disconnected') {
          setConnectingDeviceId(null);
        }
      },
      // Called on BLE errors (scan failure, connection failure, etc.)
      onError: (message: string) => {
        setErrorMessage(message);
        setConnectingDeviceId(null);
      },
    });

    return () => {
      bleManager.stopScan();
    };
  }, [onDeviceConnected]);

  // Clear the auto-stop timer on unmount
  useEffect(() => {
    return () => {
      if (scanTimerRef.current) {
        clearTimeout(scanTimerRef.current);
      }
    };
  }, []);

  /**
   * Auto-reconnect to last known device on mount.
   * Requests permissions, checks BT state, then attempts connection.
   * Falls back to normal scan UI on failure.
   */
  useEffect(() => {
    let cancelled = false;

    const tryAutoConnect = async () => {
      if (skipAutoConnect) {
        return;
      }
      const lastDevice = await bleManager.getLastDevice();
      if (!lastDevice || cancelled) {
        return;
      }

      // Request permissions first
      const hasPermissions = await requestBLEPermissions();
      if (!hasPermissions || cancelled) {
        return;
      }

      // Check Bluetooth is on
      const btState = await bleManager.checkBluetoothState();
      if (btState !== State.PoweredOn || cancelled) {
        return;
      }

      setAutoConnecting(true);
      setAutoConnectName(lastDevice.name);

      const success = await bleManager.autoConnect(lastDevice.id, 5000);

      if (!cancelled && !success) {
        setAutoConnecting(false);
        setAutoConnectName(null);
      }
    };

    tryAutoConnect();

    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Start scanning for BLE devices.
   * First requests permissions, then checks if Bluetooth is enabled.
   */
  const startScan = useCallback(async () => {
    setErrorMessage(null);

    // Step 1: Request platform-specific BLE permissions
    const hasPermissions = await requestBLEPermissions();
    if (!hasPermissions) {
      return;
    }

    // Step 2: Ensure Bluetooth adapter is powered on
    const btState = await bleManager.checkBluetoothState();
    if (btState === State.Unauthorized) {
      setErrorMessage('Bluetooth permission denied. Enable it in Settings.');
      return;
    }
    if (btState !== State.PoweredOn) {
      Alert.alert(
        'Bluetooth Disabled',
        'Please enable Bluetooth in your device settings to scan for your stair lift.',
      );
      // Wait for Bluetooth to be enabled
      try {
        await bleManager.waitForPoweredOn();
      } catch (error: any) {
        setErrorMessage(
          error?.message || 'Bluetooth is not available on this device.',
        );
        return;
      }
    }

    // Step 3: Clear previous results and start scanning
    devicesRef.current.clear();
    setDevices([]);
    setScanning(true);
    bleManager.startScan();

    // Auto-stop scan after 15 seconds to save battery
    if (scanTimerRef.current) {
      clearTimeout(scanTimerRef.current);
    }
    scanTimerRef.current = setTimeout(() => {
      scanTimerRef.current = null;
      bleManager.stopScan();
      setScanning(false);
    }, 15000);
  }, []);

  /**
   * Stop the current BLE scan.
   */
  const stopScan = useCallback(() => {
    bleManager.stopScan();
    if (scanTimerRef.current) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    setScanning(false);
  }, []);

  /**
   * Connect to a selected BLE device.
   * Stops scanning first, then initiates connection.
   */
  const connectToDevice = useCallback(
    async (device: DiscoveredDevice) => {
      // Stop scanning — we found our device
      stopScan();
      setConnectingDeviceId(device.id);
      setErrorMessage(null);

      const success = await bleManager.connect(device.id);
      if (!success) {
        setConnectingDeviceId(null);
      }
    },
    [stopScan],
  );

  /**
   * Render a single device item in the scan results list.
   * Shows device name, truncated ID, and signal strength (RSSI in dBm).
   */
  const renderDevice = ({item}: {item: DiscoveredDevice}) => {
    const isConnecting = connectingDeviceId === item.id;
    const signalColor = getSignalColor(item.rssi);

    return (
      <TouchableOpacity
        style={[styles.deviceItem, isConnecting && styles.deviceItemConnecting]}
        onPress={() => connectToDevice(item)}
        disabled={isConnecting || connectionStatus === 'connecting'}
        activeOpacity={0.7}>
        {/* Signal indicator bar on the left */}
        <View style={[styles.signalBar, {backgroundColor: signalColor}]} />

        <View style={styles.deviceContent}>
          <View style={styles.deviceInfo}>
            <Text style={styles.deviceName}>{item.name}</Text>
            <Text style={styles.deviceId}>{item.id.substring(0, 20)}</Text>
          </View>
          <View style={styles.deviceMeta}>
            {isConnecting ? (
              <ActivityIndicator size="small" color="#6C63FF" />
            ) : (
              <>
                <Text style={[styles.rssiValue, {color: signalColor}]}>
                  {item.rssi != null ? `${item.rssi}` : '--'}
                  <Text style={styles.rssiUnit}> dBm</Text>
                </Text>
                <Text style={[styles.signalLabel, {color: signalColor}]}>
                  {getSignalLabel(item.rssi)}
                </Text>
              </>
            )}
          </View>
        </View>

        {/* Connect arrow */}
        {!isConnecting && (
          <Text style={styles.connectArrow}>&#8250;</Text>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header area */}
      <View style={styles.header}>
        <Text style={styles.bluetoothIcon}>&#9095;</Text>
        <Text style={styles.title}>Find Your Stair Lift</Text>
        <Text style={styles.subtitle}>
          Discover nearby BLE devices and connect
        </Text>
      </View>

      {/* Auto-reconnect overlay */}
      {autoConnecting && (
        <View style={styles.autoConnectContainer}>
          <ActivityIndicator size="large" color="#6C63FF" />
          <Text style={styles.autoConnectTitle}>
            Reconnecting to {autoConnectName}...
          </Text>
          <Text style={styles.autoConnectSub}>
            Looking for your last device
          </Text>
          <TouchableOpacity
            style={styles.autoConnectCancel}
            onPress={() => {
              setAutoConnecting(false);
              setAutoConnectName(null);
            }}>
            <Text style={styles.autoConnectCancelText}>Skip</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Error message display */}
      {errorMessage && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorIcon}>!</Text>
          <Text style={styles.errorText}>{errorMessage}</Text>
          <TouchableOpacity
            onPress={() => setErrorMessage(null)}
            style={styles.dismissButton}>
            <Text style={styles.dismissText}>&#10005;</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Scan / Stop button */}
      <Animated.View style={{transform: [{scale: pulseAnim}]}}>
        <TouchableOpacity
          style={[styles.scanButton, scanning && styles.scanButtonActive]}
          onPress={scanning ? stopScan : startScan}
          disabled={connectionStatus === 'connecting'}
          activeOpacity={0.8}>
          {scanning && (
            <ActivityIndicator
              size="small"
              color="#FFF"
              style={styles.scanButtonLoader}
            />
          )}
          <Text style={styles.scanButtonText}>
            {scanning ? 'Stop Scanning' : 'Scan for Devices'}
          </Text>
        </TouchableOpacity>
      </Animated.View>

      {/* Scanning indicator */}
      {scanning && (
        <View style={styles.scanningRow}>
          <View style={styles.scanDot} />
          <Text style={styles.scanningText}>
            Scanning for nearby devices...
          </Text>
        </View>
      )}

      {/* Device list */}
      {devices.length > 0 ? (
        <>
          <View style={styles.listHeader}>
            <Text style={styles.listHeaderText}>
              Discovered Devices ({devices.length})
            </Text>
          </View>
          <FlatList
            data={devices}
            renderItem={renderDevice}
            keyExtractor={item => item.id}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          />
        </>
      ) : (
        !scanning && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>&#128225;</Text>
            <Text style={styles.emptyTitle}>No Devices Found</Text>
            <Text style={styles.emptyText}>
              Tap "Scan for Devices" to search for nearby Bluetooth devices
            </Text>
          </View>
        )
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0E1A',
    paddingHorizontal: 20,
  },
  // Header
  header: {
    alignItems: 'center',
    paddingTop: 24,
    paddingBottom: 20,
  },
  bluetoothIcon: {
    fontSize: 48,
    color: '#6C63FF',
    marginBottom: 8,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 15,
    color: '#8A8FA8',
    marginTop: 6,
  },
  // Auto-connect
  autoConnectContainer: {
    backgroundColor: '#141929',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#6C63FF30',
    padding: 30,
    marginBottom: 20,
    alignItems: 'center',
  },
  autoConnectTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#EAEDF5',
    marginTop: 16,
  },
  autoConnectSub: {
    fontSize: 14,
    color: '#8A8FA8',
    marginTop: 6,
  },
  autoConnectCancel: {
    marginTop: 20,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#1E2340',
  },
  autoConnectCancelText: {
    color: '#8A8FA8',
    fontSize: 15,
    fontWeight: '600',
  },
  // Error
  errorContainer: {
    backgroundColor: '#2A1520',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FF525240',
    padding: 14,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  errorIcon: {
    color: '#FF5252',
    fontSize: 18,
    fontWeight: 'bold',
    marginRight: 10,
    backgroundColor: '#FF525230',
    width: 28,
    height: 28,
    borderRadius: 14,
    textAlign: 'center',
    lineHeight: 28,
    overflow: 'hidden',
  },
  errorText: {
    color: '#FF8A80',
    fontSize: 14,
    flex: 1,
  },
  dismissButton: {
    padding: 6,
  },
  dismissText: {
    color: '#8A8FA8',
    fontSize: 16,
  },
  // Scan button
  scanButton: {
    backgroundColor: '#6C63FF',
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginBottom: 16,
    shadowColor: '#6C63FF',
    shadowOffset: {width: 0, height: 6},
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  scanButtonActive: {
    backgroundColor: '#FF6B35',
    shadowColor: '#FF6B35',
  },
  scanButtonLoader: {
    marginRight: 10,
  },
  scanButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  // Scanning indicator
  scanningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  scanDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#6C63FF',
    marginRight: 10,
  },
  scanningText: {
    fontSize: 14,
    color: '#8A8FA8',
  },
  // List header
  listHeader: {
    marginBottom: 12,
  },
  listHeaderText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#8A8FA8',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  // Device list
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 24,
  },
  deviceItem: {
    backgroundColor: '#141929',
    borderRadius: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1E2340',
  },
  deviceItemConnecting: {
    borderColor: '#6C63FF',
    backgroundColor: '#1A1F38',
  },
  signalBar: {
    width: 4,
    alignSelf: 'stretch',
  },
  deviceContent: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    paddingLeft: 14,
  },
  deviceInfo: {
    flex: 1,
    marginRight: 12,
  },
  deviceName: {
    fontSize: 17,
    fontWeight: '700',
    color: '#EAEDF5',
  },
  deviceId: {
    fontSize: 12,
    color: '#555B78',
    marginTop: 4,
    fontFamily: 'monospace',
  },
  deviceMeta: {
    alignItems: 'flex-end',
    minWidth: 65,
  },
  rssiValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  rssiUnit: {
    fontSize: 11,
    fontWeight: '400',
  },
  signalLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  connectArrow: {
    color: '#555B78',
    fontSize: 28,
    paddingRight: 14,
    fontWeight: '300',
  },
  // Empty state
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
    marginTop: -40,
  },
  emptyIcon: {
    fontSize: 56,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#EAEDF5',
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 15,
    color: '#555B78',
    textAlign: 'center',
    lineHeight: 22,
  },
});

export default ScannerScreen;
