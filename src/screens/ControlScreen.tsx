/**
 * ControlScreen - Stair Lift Movement Control Interface
 *
 * This screen provides two large buttons for controlling
 * the stair lift:
 *
 *   [  UP  ]   - Tap to climb stairs (sends "UP")
 *   [ DOWN ]   - Tap to descend stairs (sends "DN")
 *
 * Commands are sent as UTF-8 strings via Nordic UART Service.
 */

import React, { useState, useEffect, useCallback, useRef, MutableRefObject } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Animated,
  Easing,
} from 'react-native';
import bleManager, {
  COMMAND,
  ConnectionStatus,
} from '../services/ble/BLEManager';

interface ControlScreenProps {
  onDisconnect: () => void;
}

const ControlScreen: React.FC<ControlScreenProps> = ({ onDisconnect }) => {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connected');
  const [activeCommand, setActiveCommand] = useState<string>('IDLE');
  const [activeButton, setActiveButton] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('right');

  // Glow animation for the status dot
  const glowAnim = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const glow = Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, {
          toValue: 1,
          duration: 1200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(glowAnim, {
          toValue: 0.4,
          duration: 1200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    glow.start();
    return () => glow.stop();
  }, [glowAnim]);

  // Ref to hold the repeating interval for continuous command sending
  const intervalRef: MutableRefObject<ReturnType<typeof setInterval> | null> =
    useRef(null);

  /**
   * FIX Bug 4: extracted interval cleanup into a reusable helper so both
   * the button release handler AND the disconnect handler can call it.
   * Previously, if the connection dropped while a button was held, the
   * interval kept running indefinitely.
   */
  const clearCommandInterval = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastErrorAtRef = useRef(0);
  const manualDisconnectRef = useRef(false);
  const writeInFlightRef = useRef(false);

  // Show at most one error toast every 2 seconds
  const showError = useCallback((message: string) => {
    const now = Date.now();
    if (now - lastErrorAtRef.current < 2000) {
      return;
    }
    lastErrorAtRef.current = now;
    setErrorMessage(message);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setErrorMessage(null), 4000);
  }, []);

  useEffect(() => {
    bleManager.setCallbacks({
      onConnectionChange: (status: ConnectionStatus) => {
        setConnectionStatus(status);
        if (status === 'disconnected') {
          clearCommandInterval();
          setActiveButton(null);
          setActiveCommand('IDLE');
          if (manualDisconnectRef.current) {
            return;
          }
          Alert.alert(
            'Connection Lost',
            'The connection to the stair lift has been lost.',
            [{ text: 'OK', onPress: onDisconnect }],
          );
        }
      },
      onError: (message: string) => {
        clearCommandInterval();
        showError(message);
      },
    });
    return () => bleManager.setCallbacks({});
  }, [onDisconnect, clearCommandInterval, showError]);

  const isConnected = connectionStatus === 'connected';

  // Clean up interval and error timer on unmount
  useEffect(() => {
    return () => {
      clearCommandInterval();
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, [clearCommandInterval]);

  const sendCommand = useCallback(
    async (command: string) => {
      if (!isConnected) {
        return;
      }
      // Skip this tick if the previous write has not finished
      if (writeInFlightRef.current) {
        return;
      }
      writeInFlightRef.current = true;
      try {
        await bleManager.sendCommand(command as 'UP' | 'DN');
      } finally {
        writeInFlightRef.current = false;
      }
    },
    [isConnected],
  );

  const sendCommandRef = useRef(sendCommand);
  useEffect(() => {
    sendCommandRef.current = sendCommand;
  }, [sendCommand]);

  /**
   * Start sending a command repeatedly every 100ms while button is held.
   *
   * - `command` is the logical button pressed (MOVE_UP or MOVE_DOWN).
   * - `actualCommand` is what gets sent to BLE after applying the side swap.
   * - `activeButton` tracks which button is visually highlighted (based on
   *   which button was physically pressed, NOT what was sent to BLE).
   *   This fixes the bug where pressing UP on left side highlighted DOWN.
   * - `activeCommand` tracks what's physically happening (Climbing/Descending)
   *   and drives the status badge. It uses actualCommand so the badge is accurate.
   */
  const handlePressIn = useCallback(
    (command: string) => {
      if (!isConnected) {
        return;
      }
      clearCommandInterval();
      // Swap the BLE command when side is left
      const actualCommand =
        side === 'left'
          ? command === COMMAND.MOVE_UP
            ? COMMAND.MOVE_DOWN
            : COMMAND.MOVE_UP
          : command;

      // Track which button is physically pressed — used for button highlight only
      setActiveButton(command);

      // Track what's actually happening physically — used for status badge only
      setActiveCommand(actualCommand === COMMAND.MOVE_UP ? 'MOVING UP' : 'MOVING DOWN');

      // Send immediately on press, then repeat every 100ms while held
      sendCommandRef.current(actualCommand);
      intervalRef.current = setInterval(() => {
        sendCommandRef.current(actualCommand);
      }, 100);
    },
    [isConnected, clearCommandInterval, side],
  );

  /**
   * Stop sending commands when button is released.
   * The firmware stops automatically when signals stop.
   */
  const handlePressOut = useCallback(() => {
    clearCommandInterval();
    setActiveButton(null);
    setActiveCommand('IDLE');
  }, [clearCommandInterval]);

  const handleDisconnect = useCallback(async () => {
    manualDisconnectRef.current = true;
    clearCommandInterval();
    await bleManager.disconnect();
    onDisconnect();
  }, [onDisconnect, clearCommandInterval]);

  const getStatusConfig = () => {
    if (activeCommand === 'MOVING UP') {
      return { label: 'Climbing', color: '#00E676', bg: '#00E67615' };
    }
    if (activeCommand === 'MOVING DOWN') {
      return { label: 'Descending', color: '#448AFF', bg: '#448AFF15' };
    }
    return { label: 'Idle', color: '#8A8FA8', bg: '#8A8FA815' };
  };

  const statusConfig = getStatusConfig();

  return (
    <View style={styles.container}>
      {/* Connection status bar */}
      <View style={styles.statusBar}>
        <View style={styles.statusLeft}>
          <Animated.View
            style={[
              styles.statusDot,
              {
                backgroundColor: isConnected ? '#00E676' : '#FF5252',
                opacity: isConnected ? glowAnim : 1,
              },
            ]}
          />
          <View>
            <Text style={styles.statusLabel}>
              {isConnected
                ? 'Connected'
                : connectionStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Disconnected'}
            </Text>
            <Text style={styles.statusSub}>Bluetooth LE</Text>
          </View>
        </View>
        {isConnected && (
          <TouchableOpacity
            style={styles.disconnectButton}
            onPress={handleDisconnect}
            activeOpacity={0.7}>
            <Text style={styles.disconnectText}>Disconnect</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Active command display */}
      <View style={[styles.commandBadge, { backgroundColor: statusConfig.bg }]}>
        <View style={[styles.commandDot, { backgroundColor: statusConfig.color }]} />
        <Text style={[styles.commandText, { color: statusConfig.color }]}>
          {statusConfig.label}
        </Text>
      </View>

      {/* Error display */}
      {errorMessage && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}

      {/* Side toggle */}
      <View style={styles.sideToggleContainer}>
        <Text style={styles.sideToggleLabel}>Lift Side</Text>
        <View style={styles.sideToggle}>
          <TouchableOpacity
            style={[styles.sideOption, side === 'left' && styles.sideOptionActive]}
            onPress={() => setSide('left')}
            activeOpacity={0.8}>
            <Text
              style={[
                styles.sideOptionText,
                side === 'left' && styles.sideOptionTextActive,
              ]}>
              Left
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.sideOption, side === 'right' && styles.sideOptionActive]}
            onPress={() => setSide('right')}
            activeOpacity={0.8}>
            <Text
              style={[
                styles.sideOptionText,
                side === 'right' && styles.sideOptionTextActive,
              ]}>
              Right
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Control buttons */}
      <View style={styles.controlsContainer}>
        {/*
          UP button:
          - activeButton === COMMAND.MOVE_UP controls the highlight (which button was pressed)
          - The icon flips based on side to show the physical direction
        */}
        <TouchableOpacity
          style={[
            styles.controlButton,
            side === 'right' ? styles.upButton : styles.downButton,
            activeButton === COMMAND.MOVE_UP && styles.upButtonActive,
            !isConnected && styles.buttonDisabled,
          ]}
          onPressIn={() => handlePressIn(COMMAND.MOVE_UP)}
          onPressOut={handlePressOut}
          disabled={!isConnected}
          activeOpacity={0.8}>
          <Text style={styles.buttonIcon}>
            {side === 'right' ? '\u25B2' : '\u25BC'}
          </Text>
        </TouchableOpacity>

        {/*
          DOWN button:
          - activeButton === COMMAND.MOVE_DOWN controls the highlight (which button was pressed)
          - The icon flips based on side to show the physical direction
        */}
        <TouchableOpacity
          style={[
            styles.controlButton,
            side === 'right' ? styles.downButton : styles.upButton,
            activeButton === COMMAND.MOVE_DOWN && styles.downButtonActive,
            !isConnected && styles.buttonDisabled,
          ]}
          onPressIn={() => handlePressIn(COMMAND.MOVE_DOWN)}
          onPressOut={handlePressOut}
          disabled={!isConnected}
          activeOpacity={0.8}>
          <Text style={styles.buttonIcon}>
            {side === 'right' ? '\u25BC' : '\u25B2'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0E1A',
  },
  // Status bar
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: '#111628',
    borderBottomWidth: 1,
    borderBottomColor: '#1E2340',
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 12,
  },
  statusLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: '#EAEDF5',
  },
  statusSub: {
    fontSize: 12,
    color: '#555B78',
    marginTop: 1,
  },
  disconnectButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FF525215',
    borderWidth: 1,
    borderColor: '#FF525230',
  },
  disconnectText: {
    color: '#FF5252',
    fontSize: 14,
    fontWeight: '600',
  },
  // Command badge
  commandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    marginTop: 20,
    marginBottom: 8,
  },
  commandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 10,
  },
  commandText: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  // Error
  errorContainer: {
    backgroundColor: '#2A1520',
    marginHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FF525240',
    padding: 12,
    marginTop: 12,
  },
  errorText: {
    color: '#FF8A80',
    fontSize: 14,
    textAlign: 'center',
  },
  // Controls
  controlsContainer: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    gap: 20,
  },
  controlButton: {
    flex: 1,
    height: 220,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  buttonIcon: {
    fontSize: 80,
    color: '#EAEDF5',
  },
  upButton: {
    backgroundColor: '#0D2818',
    borderColor: '#00E67640',
    shadowColor: '#00E676',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  upButtonActive: {
    backgroundColor: '#1A4028',
    borderColor: '#00E67680',
    shadowOpacity: 0.6,
  },
  downButton: {
    backgroundColor: '#0D1828',
    borderColor: '#448AFF40',
    shadowColor: '#448AFF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  downButtonActive: {
    backgroundColor: '#142840',
    borderColor: '#448AFF80',
    shadowOpacity: 0.6,
  },
  buttonDisabled: {
    opacity: 0.3,
  },
  // Side toggle
  sideToggleContainer: {
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 4,
  },
  sideToggleLabel: {
    fontSize: 13,
    color: '#555B78',
    fontWeight: '600',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  sideToggle: {
    flexDirection: 'row',
    backgroundColor: '#111628',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1E2340',
    overflow: 'hidden',
  },
  sideOption: {
    paddingHorizontal: 36,
    paddingVertical: 12,
  },
  sideOptionActive: {
    backgroundColor: '#1E2340',
  },
  sideOptionText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#555B78',
    letterSpacing: 1,
  },
  sideOptionTextActive: {
    color: '#EAEDF5',
  },
});

export default ControlScreen;
