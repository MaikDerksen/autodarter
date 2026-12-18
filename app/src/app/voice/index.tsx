import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { REQUIRE_CALL_DEFAULT, REQUIRE_CALL_MAX, requireCallText, type VoicePack } from '@shared';
import { Badge, Button, Card, ErrorText, Field, H2, Loading, P, Screen, Segmented } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { say } from '@/lib/caller';
import { colors, radius } from '@/lib/theme';
import { useVoicePacks } from '@/lib/voice';

export default function VoicePacksScreen() {
  const { data, error, loading, reload, setData } = useVoicePacks();
  const { user, refreshUser } = useAuth();
  const [rules, setRules] = useState(false);
  const [reqText, setReqText] = useState<string | null>(null);
  const [reqMsg, setReqMsg] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading && !data) return <Loading />;

  const activate = async (packId: string | null) => {
    setBusy(packId ?? 'standard');
    setActionError(null);
    try {
      await api('/api/me/voice-pack', { method: 'PUT', body: { packId } });
      if (data) setData({ ...data, activeId: packId });
      void refreshUser();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!name.trim()) return;
    setBusy('create');
    setActionError(null);
    try {
      const pack = await api<VoicePack>('/api/voice-packs', { body: { name: name.trim() } });
      setName('');
      await reload();
      router.push(`/voice/${pack.id}`);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const packs = data?.packs ?? [];
  const mine = packs.filter((p) => p.mine);
  const shared = packs.filter((p) => !p.mine);
  const reqValue = reqText ?? user?.requireCall ?? '';
  // cricket / around the clock calls: saved right away, without touching the draft of the require text
  const saveCaller = async (caller: { atcNext?: boolean; onlyScoring?: boolean }) => {
    setActionError(null);
    try {
      await api('/api/auth/me', { method: 'PATCH', body: { caller } });
      await refreshUser();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  const saveRequire = async (body: { requireCall?: string | null; requireCallOn?: boolean }) => {
    setActionError(null);
    setReqMsg(null);
    try {
      await api('/api/auth/me', { method: 'PATCH', body });
      await refreshUser();
      setReqText(null);
      setReqMsg('Gespeichert');
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  return (
    <Screen maxWidth={720}>
      <Card>
        <Pressable onPress={() => setRules(!rules)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="button">
          <Ionicons name="help-circle" size={20} color={colors.info} />
          <Text style={[s.title, { flex: 1 }]}>Wer spricht wann?</Text>
          <Ionicons name={rules ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
        </Pressable>
        {rules ? (
          <View style={{ gap: 8 }}>
            {[
              ['1', 'Beim Spielstart steht unter jedem Spieler seine Stimme. Wählst du dort ein Paket oder „Standardstimme“, gilt genau das.'],
              ['2', 'Steht dort „Automatisch“ und „Jeder mit eigener Stimme“: Freunde mit Konto bekommen „Deine Stimme“ aus ihrem eigenen Profil. Gäste und wer keine gewählt hat, bekommen deine.'],
              ['3', 'Steht dort „Automatisch“ und „Alle mit meiner Stimme“: alle Spieler bekommen deine Stimme.'],
              ['4', '„Game on“ zum Start sagt immer die Stimme dessen, der das Spiel startet.'],
              ['5', 'Hat das Paket für eine Ansage keine Aufnahme, sagt sie die Standardstimme (Computerstimme).'],
            ].map(([n, t]) => (
              <View key={n} style={{ flexDirection: 'row', gap: 10 }}>
                <Text style={s.ruleNo}>{n}</Text>
                <Text style={[s.sub, { flex: 1 }]}>{t}</Text>
              </View>
            ))}
            <P muted>Im Spiel zeigt das Ansagen-Protokoll (bei eingeschaltetem Ton) jede Ansage: Aufnahme, Standardstimme oder warum es nicht geklappt hat.</P>
          </View>
        ) : null}
      </Card>

      <Card>
        <H2>Deine Stimme</H2>
        <P muted>Das Paket für deine Würfe – und für alle ohne eigene Stimme in Spielen, die du startest.</P>
        <ChoiceRow
          title="Standardstimme"
          sub="Computerstimme, sagt alles an"
          active={!data?.activeId}
          busy={busy === 'standard'}
          onPress={() => activate(null)}
        />
        {packs.map((p) => (
          <ChoiceRow
            key={p.id}
            title={p.name}
            sub={`${p.mine ? 'Dein Paket' : `von ${p.ownerName}`} · ${p.keys.length} Ansagen eingesprochen`}
            active={data?.activeId === p.id}
            busy={busy === p.id}
            onPress={() => activate(p.id)}
          />
        ))}
        <ErrorText>{actionError ?? error}</ErrorText>
      </Card>

      <Card>
        <H2>Ansage vor dem Wurf</H2>
        <P muted>
          Kann der Spieler, der dran ist, auschecken (X01), sagt die App z. B. „Max, you require 121“. Text frei wählbar: {'{name}'} =
          Spieler, {'{points}'} = Rest. Hat das Stimmen-Paket eine Aufnahme für „You require“, spricht es diesen Teil selbst.
        </P>
        <Segmented<'on' | 'off'>
          options={[
            { value: 'on', label: 'An' },
            { value: 'off', label: 'Aus' },
          ]}
          value={user?.requireCallOn === false ? 'off' : 'on'}
          onChange={(v) => void saveRequire({ requireCallOn: v === 'on' })}
        />
        <Field
          label="Text"
          value={reqValue}
          placeholder={REQUIRE_CALL_DEFAULT}
          onChangeText={setReqText}
          maxLength={REQUIRE_CALL_MAX}
          autoCapitalize="none"
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button title="Anhören" icon="play" variant="secondary" onPress={() => say(requireCallText(reqValue, 'Max', 121))} />
          {reqText !== null && reqText !== (user?.requireCall ?? '') ? (
            <Button title="Speichern" icon="save" onPress={() => void saveRequire({ requireCall: reqText.trim() || null })} />
          ) : null}
          {user?.requireCall ? <Button title="Standardtext" variant="ghost" onPress={() => void saveRequire({ requireCall: null })} /> : null}
        </View>
        {reqMsg ? <Text style={{ color: colors.accent }}>{reqMsg}</Text> : null}
      </Card>

      <Card>
        <H2>Cricket & Around the Clock</H2>
        <Text style={s.title}>Around the Clock: nächstes Ziel ansagen</Text>
        <P muted>Ist ein Spieler dran, sagt die App sein Ziel („Max, 5“), nach jedem Treffer das neue („next 7“).</P>
        <Segmented<'on' | 'off'>
          options={[
            { value: 'on', label: 'An' },
            { value: 'off', label: 'Aus' },
          ]}
          value={user?.caller?.atcNext === false ? 'off' : 'on'}
          onChange={(v) => void saveCaller({ atcNext: v === 'on' })}
        />
        <Text style={[s.title, { marginTop: 8 }]}>Nur Würfe ansagen, die zählen</Text>
        <P muted>Cricket: nur Treffer auf Zahlen, die noch zählen. Around the Clock: nur Treffer aufs Ziel. Aus = jeder Dart wird angesagt.</P>
        <Segmented<'on' | 'off'>
          options={[
            { value: 'on', label: 'Nur was zählt' },
            { value: 'off', label: 'Jeder Dart' },
          ]}
          value={user?.caller?.onlyScoring === false ? 'off' : 'on'}
          onChange={(v) => void saveCaller({ onlyScoring: v === 'on' })}
        />
        <P muted>Gilt für die Ansagen auf diesem Konto – auf dem Gerät, auf dem du angemeldet bist und der Ton an ist.</P>
      </Card>

      <Card>
        <H2>Deine Stimmen-Pakete</H2>
        {mine.length === 0 ? <P muted>Noch kein eigenes Paket. Leg eins an und sprich nur das ein, worauf du Lust hast – z. B. 180 oder Big Fish.</P> : null}
        {mine.map((p) => (
          <PackRow key={p.id} pack={p} />
        ))}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Neues Paket" placeholder="z. B. Maiks Caller" value={name} onChangeText={setName} onSubmitEditing={create} />
          </View>
          <Button title="Anlegen" icon="add" onPress={create} loading={busy === 'create'} disabled={!name.trim()} />
        </View>
      </Card>

      {shared.length ? (
        <Card>
          <H2>Von Freunden geteilt</H2>
          {shared.map((p) => (
            <PackRow key={p.id} pack={p} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

function ChoiceRow({ title, sub, active, busy, onPress }: { title: string; sub: string; active: boolean; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={active || busy}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      style={({ pressed }) => [s.row, active && s.rowActive, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? colors.accent : colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.sub}>{sub}</Text>
      </View>
      {busy ? <Text style={s.sub}>…</Text> : null}
    </Pressable>
  );
}

function PackRow({ pack }: { pack: VoicePack }) {
  return (
    <Pressable onPress={() => router.push(`/voice/${pack.id}`)} style={({ pressed }) => [s.row, pressed && { opacity: 0.8 }]}>
      <Ionicons name="mic" size={20} color={colors.text} />
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{pack.name}</Text>
        <Text style={s.sub}>
          {pack.mine ? '' : `von ${pack.ownerName} · `}
          {pack.keys.length} Ansagen eingesprochen
        </Text>
      </View>
      {pack.mine ? <Badge label={pack.shared ? 'Geteilt' : 'Privat'} color={pack.shared ? colors.info : colors.muted} /> : null}
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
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
  rowActive: { borderColor: colors.accent },
  title: { color: colors.text, fontWeight: '700', fontSize: 15 },
  sub: { color: colors.muted, fontSize: 13 },
  ruleNo: { color: colors.info, fontWeight: '900', width: 16 },
});
