/**
 * BluetoothApp - Stair-Climbing Wheelchair Controller
 *
 * Main entry point for the BLE wheelchair control application.
 *
 * Navigation flow:
 *   ScannerScreen → (connect to device) → ControlScreen
 *   ControlScreen → (disconnect) → ScannerScreen
 *
 * Uses simple state-based navigation instead of react-navigation
 * to keep dependencies minimal and the app lightweight.
 */

import React, { useState, useCallback, useRef } from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import ScannerScreen from './src/screens/ScannerScreen';
import ControlScreen from './src/screens/ControlScreen';

type Screen = 'scanner' | 'control';

function App(): React.JSX.Element {
  const [currentScreen, setCurrentScreen] = useState<Screen>('scanner');
  // Track if user manually disconnected — skip auto-reconnect in that case
  const manualDisconnectRef = useRef(false);

  // Navigate to control screen after successful BLE connection
  const handleDeviceConnected = useCallback(() => {
    manualDisconnectRef.current = false;
    setCurrentScreen('control');
  }, []);

  // Return to scanner screen after disconnection
  const handleDisconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    setCurrentScreen('scanner');
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor="#0A0E1A" translucent />
      <SafeAreaView style={styles.container}>
        {currentScreen === 'scanner' ? (
          <ScannerScreen
            onDeviceConnected={handleDeviceConnected}
            skipAutoConnect={manualDisconnectRef.current}
          />
        ) : (
          <ControlScreen onDisconnect={handleDisconnect} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0E1A',
  },
});

export default App;
