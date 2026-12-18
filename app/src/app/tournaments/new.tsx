import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { bracketRounds, describeSettings, type InOutMode, type MatchSettings, type TournamentDetail } from '@shared';
import { OnlineDot } from '@/components/OnlineDot';
import { Button, Card, ErrorText, Field, H2, P, Screen, Segmented, Stepper, styles as ui } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useFriends } from '@/lib/friends';
import { colors, radius } from '@/lib/theme';

type Mode = '301' | '501' | 'cricket' | 'atc';

export default function NewTournamentScreen() {
  const friends = useFriends();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<Mode>('501');
  const [outMode, setOutMode] = useState<InOutMode>('double');
  const [legs, setLegs] = useState(2);
  const [months, setMonths] = useState(6);
  const [seeding, setSeeding] = useState<'random' | 'rating'>('random');
  const [includeMe, setIncludeMe] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settings: MatchSettings =
    mode === 'cricket'
      ? { mode: 'cricket', variant: 'standard', legs, maxRounds: 0 }
      : mode === 'atc'
        ? { mode: 'atc', hits: 'any', skip: true, bull: true, legs }
        : { mode: 'x01', startScore: Number(mode), inMode: 'straight', outMode, legs };
  const count = picked.length + (includeMe ? 1 : 0);
  const rounds = count >= 2 ? bracketRounds(count) : 0;

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const t = await api<TournamentDetail>('/api/tournaments', {
        body: { name: name.trim(), settings, players: picked, includeMe, months, seeding },
      });
      router.replace(`/tournaments/${t.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen maxWidth={760}>
      <Card>
        <H2>Turnier erstellen</H2>
        <Field label="Name" value={name} onChangeText={setName} placeholder="z. B. Firmen-Cup Frühjahr" maxLength={60} />
        <Text style={ui.label}>Spielmodus</Text>
        <Segmented<Mode>
          options={[
            { value: '301', label: '301' },
            { value: '501', label: '501' },
            { value: 'cricket', label: 'Cricket' },
            { value: 'atc', label: 'Clock' },
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === '301' || mode === '501' ? (
          <>
            <Text style={ui.label}>Out</Text>
            <Segmented<InOutMode>
              options={[
                { value: 'straight', label: 'Straight' },
                { value: 'double', label: 'Double' },
                { value: 'master', label: 'Master' },
              ]}
              value={outMode}
              onChange={setOutMode}
            />
          </>
        ) : null}
        <Text style={ui.label}>Pro Turnierspiel</Text>
        <Stepper value={legs} onChange={setLegs} min={1} max={7} format={(v) => (v === 1 ? '1 Leg' : `First to ${v} Legs`)} />
        <Text style={ui.label}>Dauer</Text>
        <Segmented<number>
          options={[
            { value: 1, label: '1 Monat' },
            { value: 3, label: '3 Monate' },
            { value: 6, label: '6 Monate' },
            { value: 12, label: '1 Jahr' },
          ]}
          value={months}
          onChange={setMonths}
        />
        <Text style={ui.label}>Setzliste</Text>
        <Segmented<'random' | 'rating'>
          options={[
            { value: 'random', label: 'Auslosen' },
            { value: 'rating', label: 'Nach Rangliste' },
          ]}
          value={seeding}
          onChange={setSeeding}
        />
        <P muted>
          {seeding === 'rating'
            ? 'Die Besten der Rangliste (Champion of Champions) treffen erst spät aufeinander und bekommen bei krummen Teilnehmerzahlen die Freilose.'
            : 'Der Turnierbaum wird zufällig ausgelost.'}
        </P>
      </Card>

      <Card>
        <H2>Spieler</H2>
        <Pressable onPress={() => setIncludeMe(!includeMe)} style={s.check} accessibilityRole="checkbox" accessibilityState={{ checked: includeMe }}>
          <Ionicons name={includeMe ? 'checkbox' : 'square-outline'} size={22} color={includeMe ? colors.accent : colors.muted} />
          <Text style={s.checkText}>Ich spiele mit</Text>
        </Pressable>
        <View style={s.grid}>
          {friends.friends.map((f) => {
            const on = picked.includes(f.id);
            return (
              <Pressable
                key={f.id}
                onPress={() => toggle(f.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={[s.chip, on && { borderColor: colors.accent, backgroundColor: colors.accentDim }]}
              >
                <OnlineDot online={f.online} size={8} />
                <Text style={[s.chipText, on && { color: colors.text }]}>{f.displayName}</Text>
                {on ? <Ionicons name="checkmark" size={16} color={colors.accent} /> : null}
              </Pressable>
            );
          })}
        </View>
        {friends.loaded && friends.friends.length === 0 ? <P muted>Mitspielen können nur Freunde mit Konto – füge sie unter „Freunde“ hinzu.</P> : null}
        {friends.friends.length > 1 ? (
          <Button
            small
            variant="ghost"
            title={picked.length === friends.friends.length ? 'Keinen auswählen' : 'Alle Freunde auswählen'}
            onPress={() => setPicked(picked.length === friends.friends.length ? [] : friends.friends.map((f) => f.id))}
          />
        ) : null}
        <P muted>
          {count < 2
            ? 'Mindestens zwei Spieler.'
            : `${count} Spieler · ${rounds} Runde${rounds === 1 ? '' : 'n'} · Frist je Runde etwa ${Math.max(1, Math.round((months * 30) / rounds))} Tage`}
        </P>
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button
        title={`Turnier starten · ${describeSettings(settings)}`}
        icon="trophy"
        onPress={create}
        loading={busy}
        disabled={!name.trim() || count < 2}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  checkText: { color: colors.text, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  chipText: { color: colors.muted, fontWeight: '700' },
  note: { borderRadius: radius.md },
});
