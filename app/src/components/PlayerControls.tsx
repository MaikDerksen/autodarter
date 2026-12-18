import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MatchState } from '@shared';
import { api, errorMessage } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { colors, radius } from '@/lib/theme';
import { Button, Card, ErrorText } from './ui';

/** Is this player out of the rotation right now (coffee break or gone)? */
export function playerStatus(state: MatchState, i: number): 'paused' | 'left' | null {
  if (state.left?.[i]) return 'left';
  if (state.paused?.[i]) return 'paused';
  return null;
}

/**
 * Coffee break and "has to go" for the players of a running match. A player on a break is skipped
 * until they are back; a player who leaves is gone for good (the others play on).
 */
export function PlayerControls({ matchId, state, onState }: { matchId: string; state: MatchState; onState: (s: MatchState) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const playing = state.players.filter((_, i) => !playerStatus(state, i)).length;
  const staying = state.players.filter((_, i) => !state.left?.[i]).length;
  const away = state.players.filter((_, i) => playerStatus(state, i)).length;

  const run = async (i: number, path: string, body: unknown) => {
    setBusy(i);
    setError(null);
    try {
      const r = await api<{ state: MatchState }>(`/api/matches/${matchId}/players/${i}/${path}`, { body });
      onState(r.state);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const kick = async (i: number) => {
    const name = state.players[i].name;
    if (await confirm(`${name} rauswerfen?`, `${name} verlässt das Spiel endgültig, die anderen spielen weiter. Das Spiel zählt für ${name} als verloren.`, 'Rauswerfen')) {
      await run(i, 'kick', {});
    }
  };

  return (
    <Card style={{ gap: 10 }}>
      <Pressable onPress={() => setOpen(!open)} style={s.head} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name="people-outline" size={18} color={away ? colors.warning : colors.muted} />
        <Text style={[s.title, away ? { color: colors.text } : null]} numberOfLines={1}>
          {away ? `Spieler · ${away} gerade nicht dabei` : 'Spieler · Pause oder rauswerfen'}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
      </Pressable>
      {open ? (
        <View style={{ gap: 6 }}>
          {state.players.map((p, i) => {
            const st = playerStatus(state, i);
            return (
              <View key={p.id} style={[s.row, st === 'left' && { opacity: 0.55 }]}>
                <Ionicons
                  name={st === 'paused' ? 'cafe' : st === 'left' ? 'exit-outline' : 'person'}
                  size={18}
                  color={st === 'paused' ? colors.warning : st === 'left' ? colors.faint : colors.muted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={s.sub}>{st === 'paused' ? 'Kaffeepause – wird übersprungen' : st === 'left' ? 'hat das Spiel verlassen' : 'spielt'}</Text>
                </View>
                {st === 'paused' ? (
                  <Button small title="Zurück" icon="play" onPress={() => run(i, 'pause', { on: false })} loading={busy === i} />
                ) : st === null ? (
                  <>
                    <Button
                      small
                      variant="secondary"
                      icon="cafe-outline"
                      title="Pause"
                      onPress={() => run(i, 'pause', { on: true })}
                      disabled={playing <= 1}
                      loading={busy === i}
                    />
                    {staying > 2 ? <Button small variant="ghost" icon="exit-outline" label={`${p.name} rauswerfen`} onPress={() => kick(i)} /> : null}
                  </>
                ) : null}
              </View>
            );
          })}
          <Text style={s.hint}>
            Pause: Der Spieler wird übersprungen, bis er zurück ist – seine angefangene Aufnahme zählt. Rauswerfen geht ab drei Spielern;
            zu zweit das Spiel oben mit ✕ abbrechen.
          </Text>
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.muted, fontSize: 15, fontWeight: '600', flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.md, backgroundColor: colors.bg },
  name: { color: colors.text, fontWeight: '700' },
  sub: { color: colors.faint, fontSize: 12 },
  hint: { color: colors.faint, fontSize: 12 },
});
