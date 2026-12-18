import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { describeSettings, playable, roundName, type BoardSummary, type BracketMatch, type MatchSummary, type TournamentDetail } from '@shared';
import { formatDay } from '@/components/TournamentRow';
import { Badge, Button, Card, ErrorText, H2, Loading, P, Row, Screen } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { useBoards } from '@/lib/hooks';
import { colors, radius } from '@/lib/theme';

const BOX_H = 86;
const BOX_W = 200;

function status(m: BracketMatch): { text: string; color: string } {
  if (m.winner) {
    return m.decided === 'bye'
      ? { text: 'Freilos', color: colors.faint }
      : m.decided === 'manual'
        ? { text: 'vom Veranstalter gesetzt', color: colors.info }
        : { text: 'gespielt', color: colors.accent };
  }
  if (!m.a || !m.b) return { text: 'wartet auf den Gegner', color: colors.faint };
  const overdue = new Date(m.deadline).getTime() < Date.now();
  return overdue ? { text: `überfällig seit ${formatDay(m.deadline)}`, color: colors.danger } : { text: `bis ${formatDay(m.deadline)}`, color: colors.warning };
}

export default function TournamentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const boards = useBoards();
  const [t, setT] = useState<TournamentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<{ round: number; slot: number } | null>(null);
  const [boardId, setBoardId] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    api<TournamentDetail>(`/api/tournaments/${id}`)
      .then((r) => {
        setT(r);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  if (!t) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;

  const names = new Map(t.playerList.map((p) => [p.userId, p.name]));
  const nameOf = (uid: string | null) => (uid ? (names.get(uid) ?? '?') : '—');
  const rounds = Math.max(...t.matches.map((m) => m.round));
  const firstRound = t.matches.filter((m) => m.round === 1).length;
  const colHeight = firstRound * (BOX_H + 14);
  const current = sel ? t.matches.find((m) => m.round === sel.round && m.slot === sel.slot) ?? null : null;
  const mine = current && user && (current.a === user.id || current.b === user.id);
  const freeBoards = (boards.data ?? []).filter((b: BoardSummary) => b.online && (!b.activeMatch || b.activeMatch.ownerId === user?.id));
  const chosenBoard = boardId === undefined ? (freeBoards[0]?.id ?? null) : boardId;

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const start = (m: BracketMatch) =>
    run('start', async () => {
      const players = [m.a!, m.b!].map((uid) => (uid === user?.id ? { self: true } : { userId: uid }));
      const res = await api<{ match: MatchSummary }>('/api/matches', {
        body: { settings: t.settings, players, boardId: chosenBoard, randomOrder: true, voiceMode: 'own', tournament: { id: t.id, round: m.round, slot: m.slot } },
      });
      router.push(`/match/${res.match.id}`);
    });

  const setWinner = (m: BracketMatch, winner: string | null) =>
    run('winner', async () => {
      const text = winner ? `${nameOf(winner)} kommt weiter, ohne dass gespielt wird.` : 'Das Ergebnis wird gelöscht, das Spiel ist wieder offen.';
      if (!(await confirm(winner ? 'Sieger setzen?' : 'Ergebnis zurücksetzen?', text, winner ? 'Setzen' : 'Zurücksetzen'))) return;
      setT(await api<TournamentDetail>(`/api/tournaments/${t.id}/matches/${m.round}/${m.slot}`, { method: 'PUT', body: { winner } }));
    });

  const extend = (m: BracketMatch) =>
    run('deadline', async () => {
      const base = Math.max(Date.now(), new Date(m.deadline).getTime());
      const deadline = new Date(base + 7 * 86_400_000).toISOString();
      setT(await api<TournamentDetail>(`/api/tournaments/${t.id}/matches/${m.round}/${m.slot}`, { method: 'PUT', body: { deadline } }));
    });

  const cancel = () =>
    run('cancel', async () => {
      if (!(await confirm('Turnier abbrechen?', 'Das Turnier endet ohne Sieger. Gespielte Spiele bleiben in der Statistik.', 'Abbrechen'))) return;
      setT(await api<TournamentDetail>(`/api/tournaments/${t.id}/cancel`, { body: {} }));
    });

  const myOpen = user ? t.matches.find((m) => playable(m) && (m.a === user.id || m.b === user.id)) : undefined;

  return (
    <>
      <Stack.Screen options={{ title: t.name }} />
      <Screen maxWidth={1200}>
        <Card>
          <Row style={{ justifyContent: 'space-between' }} wrap>
            <H2>{t.name}</H2>
            <Badge
              label={t.status === 'running' ? 'Läuft' : t.status === 'finished' ? 'Beendet' : 'Abgebrochen'}
              color={t.status === 'running' ? colors.accent : colors.muted}
            />
          </Row>
          <P muted>
            {describeSettings(t.settings)} · {t.playerList.length} Spieler · {formatDay(t.startsAt)} bis {formatDay(t.endsAt)} · Veranstalter {t.ownerName}
          </P>
          {t.winnerId ? (
            <View style={s.champion}>
              <Ionicons name="trophy" size={26} color={colors.warning} />
              <Text style={s.championText}>{nameOf(t.winnerId)} gewinnt das Turnier!</Text>
            </View>
          ) : null}
          {myOpen && t.status === 'running' ? (
            <View style={s.next}>
              <Text style={s.nextText}>
                Dein {roundName(myOpen.round, rounds)} gegen {nameOf(myOpen.a === user?.id ? myOpen.b : myOpen.a)} – bis {formatDay(myOpen.deadline)}
              </Text>
              <Button small title="Auswählen" variant="secondary" onPress={() => setSel({ round: myOpen.round, slot: myOpen.slot })} />
            </View>
          ) : null}
          <ErrorText>{error}</ErrorText>
        </Card>

        <Card>
          <H2>Turnierbaum</H2>
          <ScrollView horizontal contentContainerStyle={{ gap: 18, paddingBottom: 6 }}>
            {Array.from({ length: rounds }, (_, i) => i + 1).map((r) => (
              <View key={r} style={{ width: BOX_W }}>
                <Text style={s.roundTitle}>{roundName(r, rounds)}</Text>
                <View style={{ height: colHeight, justifyContent: 'space-around' }}>
                  {t.matches
                    .filter((m) => m.round === r)
                    .map((m) => {
                      const st = status(m);
                      const active = sel?.round === m.round && sel.slot === m.slot;
                      const me = !!user && (m.a === user.id || m.b === user.id);
                      return (
                        <Pressable
                          key={m.slot}
                          onPress={() => setSel(active ? null : { round: m.round, slot: m.slot })}
                          accessibilityRole="button"
                          style={[s.box, me && { borderColor: colors.info }, active && { borderColor: colors.warning }]}
                        >
                          {[m.a, m.b].map((uid, k) => (
                            <Text
                              key={k}
                              numberOfLines={1}
                              style={[s.player, uid && m.winner === uid ? s.winner : uid && m.winner ? s.loser : null, !uid && { color: colors.faint }]}
                            >
                              {m.winner === uid && uid ? '▸ ' : ''}
                              {uid ? nameOf(uid) : m.decided === 'bye' || r === 1 ? 'Freilos' : 'offen'}
                            </Text>
                          ))}
                          <Text style={[s.boxStatus, { color: st.color }]} numberOfLines={1}>
                            {st.text}
                          </Text>
                        </Pressable>
                      );
                    })}
                </View>
              </View>
            ))}
          </ScrollView>
          <P muted>Tippe ein Spiel an für Details. Blau umrandet: deine Spiele.</P>
        </Card>

        {current ? (
          <Card>
            <H2 style={{ fontSize: 20 }}>
              {roundName(current.round, rounds)}: {nameOf(current.a)} – {nameOf(current.b)}
            </H2>
            <P muted>
              {status(current).text}
              {current.matchId ? ' · ' : ''}
            </P>
            {current.matchId ? <Button small variant="ghost" icon="disc" title="Zum Spiel" onPress={() => router.push(`/match/${current.matchId}`)} /> : null}
            {playable(current) && t.status === 'running' && (mine || t.canManage) ? (
              <View style={{ gap: 8 }}>
                <Text style={s.label}>Board für das Turnierspiel</Text>
                <View style={s.chips}>
                  {freeBoards.map((b) => (
                    <Pressable key={b.id} onPress={() => setBoardId(b.id)} style={[s.chip, chosenBoard === b.id && s.chipActive]}>
                      <Ionicons name="videocam" size={14} color={chosenBoard === b.id ? colors.text : colors.muted} />
                      <Text style={[s.chipText, chosenBoard === b.id && { color: colors.text }]}>{b.name}</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={() => setBoardId(null)} style={[s.chip, chosenBoard === null && s.chipActive]}>
                    <Ionicons name="keypad" size={14} color={chosenBoard === null ? colors.text : colors.muted} />
                    <Text style={[s.chipText, chosenBoard === null && { color: colors.text }]}>Ohne Board</Text>
                  </Pressable>
                </View>
                <Button title="Turnierspiel starten" icon="play" onPress={() => start(current)} loading={busy === 'start'} />
                <Text style={s.hint}>Nur dieses Spiel zählt fürs Turnier. Zum Einwerfen einfach ein normales Spiel starten.</Text>
              </View>
            ) : null}
            {t.canManage && t.status === 'running' ? (
              <View style={{ gap: 8, marginTop: 8 }}>
                <Text style={s.label}>Veranstalter: von Hand korrigieren</Text>
                <Row wrap>
                  {current.a && current.b
                    ? [current.a, current.b].map((uid) => (
                        <Button
                          key={uid}
                          small
                          variant="secondary"
                          icon="ribbon"
                          title={`${nameOf(uid)} gewinnt`}
                          onPress={() => setWinner(current, uid)}
                          disabled={current.winner === uid}
                        />
                      ))
                    : null}
                  {current.winner && current.decided !== 'bye' ? (
                    <Button small variant="ghost" icon="refresh" title="Ergebnis zurücksetzen" onPress={() => setWinner(current, null)} />
                  ) : null}
                  {!current.winner ? <Button small variant="ghost" icon="time" title="Frist +7 Tage" onPress={() => extend(current)} loading={busy === 'deadline'} /> : null}
                </Row>
              </View>
            ) : null}
          </Card>
        ) : null}

        <Card>
          <H2 style={{ fontSize: 20 }}>Setzliste</H2>
          <View style={s.chips}>
            {t.playerList.map((p) => (
              <View key={p.userId} style={s.chip}>
                <Text style={s.seed}>{p.seed}</Text>
                <Text style={s.chipText}>{p.name}</Text>
              </View>
            ))}
          </View>
          {t.canManage && t.status === 'running' ? (
            <Button small variant="ghost" icon="close-circle" title="Turnier abbrechen" onPress={cancel} loading={busy === 'cancel'} />
          ) : null}
        </Card>
      </Screen>
    </>
  );
}

const s = StyleSheet.create({
  champion: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: '#2a1f05' },
  championText: { color: colors.text, fontWeight: '900', fontSize: 20 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: colors.bg, flexWrap: 'wrap' },
  nextText: { color: colors.text, fontWeight: '700', flex: 1 },
  roundTitle: { color: colors.muted, fontWeight: '800', marginBottom: 6 },
  box: {
    height: BOX_H,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'space-between',
  },
  player: { color: colors.text, fontWeight: '600' },
  winner: { color: colors.accent, fontWeight: '900' },
  loser: { color: colors.faint, textDecorationLine: 'line-through' },
  boxStatus: { fontSize: 12 },
  label: { color: colors.muted, fontWeight: '700', fontSize: 13 },
  hint: { color: colors.faint, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  chipText: { color: colors.muted, fontWeight: '700' },
  seed: { color: colors.faint, fontWeight: '900', fontSize: 12 },
});
