/**
 * Platform-specific Bluetooth permission handling.
 *
 * Android:
 *   - API 31+ (Android 12+): Requires BLUETOOTH_SCAN and BLUETOOTH_CONNECT
 *   - API 23-30: Requires ACCESS_FINE_LOCATION for BLE scanning
 *
 * iOS:
 *   - Permissions are declared in Info.plist (NSBluetoothAlwaysUsageDescription)
 *   - The system prompts the user automatically on first BLE access
 */

import {Platform, PermissionsAndroid, Alert} from 'react-native';

/**
 * Request all Bluetooth-related permissions needed for BLE scanning and connection.
 * Returns true if all required permissions were granted.
 */
export async function requestBLEPermissions(): Promise<boolean> {
  if (Platform.OS === 'ios') {
    // iOS handles BLE permissions via Info.plist declarations.
    // The system shows a permission dialog automatically when BLE is first used.
    return true;
  }

  if (Platform.OS === 'android') {
    const apiLevel = Platform.Version;

    if (typeof apiLevel === 'number' && apiLevel >= 31) {
      // Android 12+ requires explicit BLUETOOTH_SCAN and BLUETOOTH_CONNECT
      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ]);

      const allGranted = Object.values(results).every(
        result => result === PermissionsAndroid.RESULTS.GRANTED,
      );

      if (!allGranted) {
        Alert.alert(
          'Permissions Required',
          'Bluetooth and Location permissions are needed to scan for and connect to the wheelchair device. Please enable them in Settings.',
        );
        return false;
      }

      return true;
    } else {
      // Android 6-11 requires location permission for BLE scanning
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Location Permission',
          message:
            'This app needs location access to scan for nearby Bluetooth devices.',
          buttonPositive: 'Allow',
          buttonNegative: 'Deny',
        },
      );

      if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert(
          'Permission Required',
          'Location permission is needed to scan for Bluetooth devices.',
        );
        return false;
      }

      return true;
    }
  }

  return false;
}
