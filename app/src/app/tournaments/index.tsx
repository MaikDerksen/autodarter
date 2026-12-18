import { router } from 'expo-router';
import type { TournamentSummary } from '@shared';
import { TournamentRow } from '@/components/TournamentRow';
import { Button, Card, ErrorText, H2, Loading, P, Screen } from '@/components/ui';
import { useFocusFetch } from '@/lib/hooks';

export default function TournamentsScreen() {
  const { data, error, loading } = useFocusFetch<TournamentSummary[]>('/api/tournaments');
  return (
    <Screen maxWidth={900}>
      <Card>
        <H2>Turniere</H2>
        <P muted>
          K.-o.-Turnier über Wochen oder Monate: Jeder Spieler sucht sich aus, wann er sein Turnierspiel spielt – jede Runde hat eine Frist.
          Freie Spiele und Einwerfen zählen nicht fürs Turnier.
        </P>
        <Button title="Turnier erstellen" icon="add" onPress={() => router.push('/tournaments/new')} />
        <ErrorText>{error}</ErrorText>
        {loading && !data ? <Loading /> : null}
        {data && data.length === 0 ? <P muted>Du bist noch in keinem Turnier.</P> : null}
        {data?.map((t) => <TournamentRow key={t.id} t={t} />)}
      </Card>
    </Screen>
  );
}
