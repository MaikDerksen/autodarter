import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { clearCallerLog, useCallerLog, type CallOutcome } from '@/lib/caller';
import { colors, radius } from '@/lib/theme';
import { Button, Card } from './ui';

const LOOK: Record<CallOutcome, { icon: 'musical-note' | 'chatbubble-ellipses' | 'swap-horizontal' | 'play-skip-forward' | 'alert-circle'; color: string; text: string }> = {
  clip: { icon: 'musical-note', color: colors.accent, text: 'Aufnahme' },
  standard: { icon: 'chatbubble-ellipses', color: colors.info, text: 'Standardstimme' },
  fallback: { icon: 'swap-horizontal', color: colors.warning, text: 'Ersatz' },
  dropped: { icon: 'play-skip-forward', color: colors.muted, text: 'übersprungen' },
  error: { icon: 'alert-circle', color: colors.danger, text: 'Fehler' },
};

/** What the caller actually played during the match: recording, standard voice, or why not. */
export function CallerLog() {
  const log = useCallerLog();
  const [open, setOpen] = useState(false);
  const problems = log.filter((e) => e.outcome === 'fallback' || e.outcome === 'error' || e.outcome === 'dropped').length;
  return (
    <Card style={{ gap: 10 }}>
      <Pressable onPress={() => setOpen(!open)} style={s.head} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name="list" size={18} color={problems ? colors.warning : colors.muted} />
        <Text style={s.title} numberOfLines={1}>
          Ansagen-Protokoll{log.length ? ` · ${log.length}` : ''}
          {problems ? ` · ${problems} Problem${problems === 1 ? '' : 'e'}` : ''}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
      </Pressable>
      {open ? (
        <View style={{ gap: 4 }}>
          {log.length === 0 ? <Text style={s.empty}>Noch keine Ansage in diesem Spiel.</Text> : null}
          {log.map((e) => {
            const look = LOOK[e.outcome];
            return (
              <View key={e.id} style={s.row}>
                <Text style={s.time}>{new Date(e.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</Text>
                <Ionicons name={look.icon} size={15} color={look.color} />
                <View style={{ flex: 1 }}>
                  <Text style={s.label} numberOfLines={1}>
                    {e.label}
                  </Text>
                  <Text style={[s.detail, { color: e.outcome === 'clip' || e.outcome === 'standard' ? colors.faint : look.color }]}>
                    {look.text} · {e.detail}
                  </Text>
                </View>
              </View>
            );
          })}
          {log.length ? <Button small variant="ghost" title="Leeren" icon="trash-outline" onPress={clearCallerLog} /> : null}
        </View>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.muted, fontSize: 15, fontWeight: '600', flex: 1 },
  empty: { color: colors.faint, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.sm, backgroundColor: colors.bg },
  time: { color: colors.faint, fontSize: 12, fontVariant: ['tabular-nums'], width: 62 },
  label: { color: colors.text, fontWeight: '700', fontSize: 14 },
  detail: { fontSize: 12 },
});
