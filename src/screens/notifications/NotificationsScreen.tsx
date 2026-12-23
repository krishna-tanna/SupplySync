import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../../store/useAppStore';
import { AppNotification } from '../../types';
import { colors, radius, spacing, typography } from '../../theme';
import { formatTimeAgo } from '../../utils/format';
import { AppHeader, Badge, Card, Chip, EmptyState, Screen } from '../../components/common/UI';

type NotifFilter = 'all' | 'unread' | 'alerts';

export function NotificationsScreen({ navigation }: any) {
  const notifications = useAppStore((s) => s.notifications);
  const markRead = useAppStore((s) => s.markNotificationRead);
  const markAllRead = useAppStore((s) => s.markAllNotificationsRead);
  const [filter, setFilter] = useState<NotifFilter>('all');

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread') return !n.read;
      if (filter === 'alerts') return n.severity === 'error' || n.severity === 'warning';
      return true;
    });
  }, [notifications, filter]);

  const handleOpen = (n: AppNotification) => {
    markRead(n.id);
    if (n.referenceType === 'order' && n.referenceId) {
      navigation.navigate('OrderDetail', { orderId: n.referenceId });
    } else if (n.referenceType === 'shipment' && n.referenceId) {
      navigation.navigate('ShipmentDetail', { shipmentId: n.referenceId });
    } else if (n.referenceType === 'ai' && n.referenceId) {
      navigation.navigate('AIRecommendationDetail', { id: n.referenceId });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <Screen edges={['top']}>
        <AppHeader
          title="Notifications"
          subtitle={`${notifications.filter((n) => !n.read).length} unread`}
          onBack={() => navigation.goBack()}
          right={
            <TouchableOpacity onPress={markAllRead}>
              <Text style={styles.markAll}>Mark all read</Text>
            </TouchableOpacity>
          }
        />
        <View style={styles.tabRow}>
          <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip label="Unread" selected={filter === 'unread'} onPress={() => setFilter('unread')} />
          <Chip label="Alerts" selected={filter === 'alerts'} onPress={() => setFilter('alerts')} />
        </View>
        <Screen scroll edges={['bottom']} contentContainerStyle={{ gap: spacing.sm, paddingTop: spacing.xs }}>
          {filtered.length === 0 ? (
            <EmptyState
              icon="notifications-off-outline"
              title="All caught up"
              message="No notifications in this filter right now."
            />
          ) : (
            filtered.map((n) => {
              const tone = n.severity === 'error' ? 'error' : n.severity === 'warning' ? 'warning' : n.severity === 'success' ? 'success' : 'info';
              const iconName: keyof typeof Ionicons.glyphMap =
                n.severity === 'error'
                  ? 'alert-circle-outline'
                  : n.severity === 'warning'
                  ? 'warning-outline'
                  : n.severity === 'success'
                  ? 'checkmark-circle-outline'
                  : 'notifications-outline';
              return (
                <Card
                  key={n.id}
                  onPress={() => handleOpen(n)}
                  style={!n.read ? styles.unreadCard : undefined}
                >
                  <View style={styles.row}>
                    <View style={[styles.iconWrap, { backgroundColor: colors.lightSage }]}>
                      <Ionicons name={iconName} size={20} color={colors.leafGreen} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.rowBetween}>
                        <Badge label={n.type.replace(/_/g, ' ')} tone={tone} />
                        <Text style={styles.time}>{formatTimeAgo(n.timestamp)}</Text>
                      </View>
                      <Text style={styles.title}>{n.title}</Text>
                      <Text style={styles.msg}>{n.message}</Text>
                    </View>
                    {!n.read ? <View style={styles.dot} /> : null}
                  </View>
                </Card>
              );
            })
          )}
        </Screen>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  markAll: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.leafGreen,
  },
  tabRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  unreadCard: {
    borderColor: colors.leafGreen,
    backgroundColor: '#FBFCF9',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...typography.bodySemiBold,
    fontSize: 14,
  },
  msg: {
    ...typography.caption,
    marginTop: 2,
    lineHeight: 18,
  },
  time: {
    fontSize: 11,
    color: colors.textMuted,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.leafGreen,
    marginTop: 6,
  },
});
