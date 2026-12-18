import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { segmentLabel, type BoardStats } from '@shared';
import { api, errorMessage } from '@/lib/api';
import { colors, radius } from '@/lib/theme';
import { Card, ErrorText, H2, Loading, P, Segmented } from './ui';

type Period = 30 | 90 | 0;

const KIND: Record<string, string> = { wrong: 'falsch erkannt', phantom: 'ohne Wurf', missed: 'nicht erkannt', other: 'sonstiges' };

function Tile({ value, label, sub, tone }: { value: string; label: string; sub?: string; tone?: string }) {
  return (
    <View style={s.tile}>
      <Text style={[s.tileValue, tone ? { color: tone } : null]}>{value}</Text>
      <Text style={s.tileLabel}>{label}</Text>
      {sub ? <Text style={s.tileSub}>{sub}</Text> : null}
    </View>
  );
}

/** Darts on this board, per player, and how well the board detected them. */
export function BoardStatsCard({ boardId }: { boardId: string }) {
  const [days, setDays] = useState<Period>(30);
  const [data, setData] = useState<BoardStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<BoardStats>(`/api/boards/${boardId}/stats?days=${days}`)
      .then((r) => {
        setData(r);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [boardId, days]);
  useEffect(load, [load]);

  const acc = data?.accuracy ?? null;
  const tone = acc === null ? undefined : acc >= 97 ? colors.accent : acc >= 90 ? colors.warning : colors.danger;

  return (
    <Card>
      <H2>Statistik dieses Boards</H2>
      <Segmented<Period>
        options={[
          { value: 30, label: '30 Tage' },
          { value: 90, label: '90 Tage' },
          { value: 0, label: 'Alles' },
        ]}
        value={days}
        onChange={(v) => {
          setDays(v);
          setData(null);
        }}
      />
      <ErrorText>{error}</ErrorText>
      {!data && !error ? <Loading /> : null}
      {data ? (
        data.darts === 0 ? (
          <P muted>In diesem Zeitraum wurde auf diesem Board noch nicht geworfen.</P>
        ) : (
          <>
            <View style={s.tiles}>
              <Tile value={String(data.darts)} label="Darts geworfen" sub={`${data.matches} Spiele`} />
              <Tile value={acc === null ? '–' : `${acc.toLocaleString('de-DE')} %`} label="Erkennungsquote" sub="ohne Korrektur" tone={tone} />
              <Tile value={String(data.corrected)} label="Korrigiert" sub={`von ${data.detected} erkannten`} />
              <Tile value={String(data.undos)} label="Rückgängig" sub="Darts zurückgenommen" />
              <Tile value={String(data.reports.total)} label="Fehlerberichte" sub={data.reports.total ? `${data.reports.phantom} ohne Wurf · ${data.reports.missed} nicht erkannt` : undefined} />
              <Tile value={String(data.manual)} label="Von Hand" sub="eingetippt" />
            </View>
            <P muted>
              Eingriffe (Korrekturen + Rückgängig): {data.interventions?.toLocaleString('de-DE') ?? '–'} pro 100 Darts · Abpraller {data.bounceOuts} · rausgefallen{' '}
              {data.fallOuts}
            </P>
            <Text style={s.section}>Spieler</Text>
            <View style={s.table}>
              <View style={[s.tr, s.th]}>
                <Text style={[s.td, s.name, s.head]}>Spieler</Text>
                <Text style={[s.td, s.num, s.head]}>Darts</Text>
                <Text style={[s.td, s.num, s.head]}>Ø X01</Text>
                <Text style={[s.td, s.num, s.head]}>Korr.</Text>
                <Text style={[s.td, s.num, s.head]}>Quote</Text>
              </View>
              {data.players.map((p) => (
                <View key={p.key} style={s.tr}>
                  <Text style={[s.td, s.name]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={[s.td, s.num]}>{p.darts}</Text>
                  <Text style={[s.td, s.num]}>{p.average === null ? '–' : p.average.toLocaleString('de-DE')}</Text>
                  <Text style={[s.td, s.num]}>{p.corrected}</Text>
                  <Text style={[s.td, s.num]}>{p.detected ? `${Math.round(((p.detected - p.corrected) / p.detected) * 100)} %` : '–'}</Text>
                </View>
              ))}
            </View>
            {data.recentReports.length ? (
              <>
                <Text style={s.section}>Letzte Fehlerberichte</Text>
                {data.recentReports.map((r) => (
                  <Text key={r.id} style={s.report} numberOfLines={1}>
                    {new Date(r.createdAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} · {KIND[r.kind] ?? r.kind}
                    {r.detected ? ` · erkannt ${segmentLabel(r.detected)}` : ''}
                    {r.actual ? ` → ${segmentLabel(r.actual)}` : r.kind === 'phantom' ? ' → kein Dart' : ''}
                  </Text>
                ))}
              </>
            ) : null}
          </>
        )
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: 140, padding: 12, borderRadius: radius.md, backgroundColor: colors.bg, gap: 2 },
  tileValue: { color: colors.text, fontSize: 26, fontWeight: '900', fontVariant: ['tabular-nums'] },
  tileLabel: { color: colors.muted, fontWeight: '700', fontSize: 13 },
  tileSub: { color: colors.faint, fontSize: 12 },
  section: { color: colors.muted, fontWeight: '700', fontSize: 13, marginTop: 6 },
  table: { borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  th: { backgroundColor: colors.bg },
  td: { color: colors.text, fontSize: 14 },
  head: { color: colors.muted, fontWeight: '700', fontSize: 12 },
  name: { flex: 1, fontWeight: '700' },
  num: { width: 56, textAlign: 'right', fontVariant: ['tabular-nums'] },
  report: { color: colors.muted, fontSize: 13 },
});
