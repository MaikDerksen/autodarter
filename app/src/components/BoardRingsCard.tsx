import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { STANDARD_RINGS, validRings, type BoardRings, type BoardSummary, type RingMeasurement } from '@shared';
import { api, errorMessage } from '@/lib/api';
import { colors, radius } from '@/lib/theme';
import { Button, Card, ErrorText, H2, P, Row } from './ui';

const ROWS: { key: keyof BoardRings; label: string }[] = [
  { key: 'tripleInner', label: 'Triple innen' },
  { key: 'tripleOuter', label: 'Triple außen' },
  { key: 'doubleInner', label: 'Double innen' },
  { key: 'doubleOuter', label: 'Double außen' },
];
const mm = (v: number | undefined) => (v === undefined ? '–' : `${v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm`);

/**
 * Ring radii of the real board. Many boards have wider double / treble rings than the standard - then a
 * dart in the inner part of the ring would be scored as a single. The board measures them in its camera
 * images; the owner takes them over.
 */
export function BoardRingsCard({ board }: { board: BoardSummary }) {
  const current = validRings(board.settings?.rings) ? board.settings!.rings! : null;
  const [result, setResult] = useState<RingMeasurement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const owner = board.role === 'owner';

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
  const measure = () => run('measure', async () => setResult(await api<RingMeasurement>(`/api/boards/${board.id}/rings/measure`, { body: {} })));
  const save = (rings: BoardRings | null) =>
    run('save', async () => {
      await api(`/api/boards/${board.id}/settings`, { method: 'PUT', body: { rings } });
      setResult(null);
    });

  return (
    <Card>
      <H2>Ringe des Boards</H2>
      <P muted>
        Viele Boards haben breitere Double- und Triple-Ringe als die Norm. Dann zählt ein Dart im inneren Teil des Rings sonst als Single. Das
        Board vermisst die Ringe in den Kamerabildern – dafür muss das Board leer sein und alle Kameras kalibriert.
      </P>
      <View style={s.table}>
        <View style={[s.tr, s.th]}>
          <Text style={[s.td, s.name, s.head]} />
          <Text style={[s.td, s.num, s.head]}>Norm</Text>
          <Text style={[s.td, s.num, s.head]}>Aktiv</Text>
          {result ? <Text style={[s.td, s.num, s.head]}>Gemessen</Text> : null}
        </View>
        {ROWS.map((r) => (
          <View key={r.key} style={s.tr}>
            <Text style={[s.td, s.name]}>{r.label}</Text>
            <Text style={[s.td, s.num, { color: colors.muted }]}>{mm(STANDARD_RINGS[r.key])}</Text>
            <Text style={[s.td, s.num]}>{mm((current ?? STANDARD_RINGS)[r.key])}</Text>
            {result ? (
              <Text style={[s.td, s.num, { color: result.ok ? colors.accent : colors.warning }]}>
                {mm(result.rings?.[r.key])}
                {result.spread[r.key] !== undefined ? ` ±${(result.spread[r.key]! / 2).toFixed(1)}` : ''}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <Text style={s.state}>{current ? 'Aktiv: die gemessenen Ringe dieses Boards.' : 'Aktiv: Normmaße.'}</Text>
      {result ? <Text style={[s.state, { color: result.ok ? colors.accent : colors.warning }]}>{result.message}</Text> : null}
      <ErrorText>{error}</ErrorText>
      {owner ? (
        <Row wrap>
          <Button title="Ringe vermessen" icon="scan-circle" variant="secondary" onPress={measure} loading={busy === 'measure'} disabled={!board.online} />
          {result?.ok && result.rings ? <Button title="Gemessene Ringe übernehmen" icon="checkmark" onPress={() => save(result.rings)} loading={busy === 'save'} /> : null}
          {current ? <Button title="Normmaße verwenden" variant="ghost" onPress={() => save(null)} loading={busy === 'save'} /> : null}
        </Row>
      ) : (
        <P muted>Vermessen kann der Besitzer des Boards.</P>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  table: { borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  th: { backgroundColor: colors.bg },
  td: { color: colors.text, fontSize: 14 },
  head: { color: colors.muted, fontWeight: '700', fontSize: 12 },
  name: { flex: 1, fontWeight: '700' },
  num: { width: 96, textAlign: 'right', fontVariant: ['tabular-nums'] },
  state: { color: colors.muted, fontSize: 13 },
});
