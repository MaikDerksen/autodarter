import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { describeSettings, type TournamentSummary } from '@shared';
import { colors, radius } from '@/lib/theme';
import { Badge } from './ui';

export const formatDay = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });

export function TournamentRow({ t }: { t: TournamentSummary }) {
  const [now] = useState(() => Date.now());
  const overdue = t.myNext && new Date(t.myNext.deadline).getTime() < now;
  return (
    <Pressable
      onPress={() => router.push(`/tournaments/${t.id}`)}
      accessibilityRole="button"
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [s.row, hovered && { backgroundColor: colors.surfaceAlt }, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name="trophy" size={20} color={t.status === 'running' ? colors.warning : colors.faint} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.title} numberOfLines={1}>
          {t.name}
        </Text>
        <Text style={s.sub} numberOfLines={2}>
          {describeSettings(t.settings)} · {t.players} Spieler · bis {formatDay(t.endsAt)}
          {t.myNext ? ` · dein nächstes Spiel: ${t.myNext.opponent ? `gegen ${t.myNext.opponent}` : 'Gegner steht noch nicht fest'}` : ''}
        </Text>
      </View>
      {t.status !== 'running' ? (
        <Badge label={t.status === 'finished' ? 'Beendet' : 'Abgebrochen'} color={colors.muted} />
      ) : overdue ? (
        <Badge label="Überfällig" color={colors.danger} />
      ) : t.myNext?.opponent ? (
        <Badge label="Du bist dran" color={colors.accent} />
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.faint} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  sub: { color: colors.muted, fontSize: 13 },
});
