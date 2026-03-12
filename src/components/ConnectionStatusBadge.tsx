/**
 * ConnectionStatusBadge - Visual indicator of BLE connection state.
 *
 * Displays a colored badge showing the current connection status:
 *   - Green dot + "Connected"
 *   - Yellow dot + "Connecting..."
 *   - Red dot + "Disconnected"
 *
 * Used at the top of screens so the user always knows the connection state.
 */

import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {ConnectionStatus} from '../services/ble/BLEManager';

interface Props {
  status: ConnectionStatus;
}

const STATUS_CONFIG = {
  connected: {color: '#00CC44', label: 'Connected'},
  connecting: {color: '#FFB300', label: 'Connecting...'},
  disconnected: {color: '#CC0000', label: 'Disconnected'},
};

const ConnectionStatusBadge: React.FC<Props> = ({status}) => {
  const config = STATUS_CONFIG[status];

  return (
    <View style={styles.container}>
      <View style={[styles.dot, {backgroundColor: config.color}]} />
      <Text style={[styles.label, {color: config.color}]}>{config.label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignSelf: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
  },
});

export default ConnectionStatusBadge;
