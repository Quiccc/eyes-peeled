import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Daily, DailyWord, LeaderboardEntry, Submission, User } from '@/api/types';
import { useAuth } from '@/auth/auth-provider';
import { Spacing } from '@/constants/theme';
import { Podium } from '@/features/leaderboard/podium';
import { RankRow } from '@/features/leaderboard/rank-row';
import { TodayScoreboard } from '@/features/today/today-scoreboard';
import { Trail } from '@/features/today/trail';
import { DemoFrame, useSampleWords } from '@/features/tutorial/demo-kit';
import { COMBO_BONUS, MAX_POINTS } from '@/lib/combo';

/**
 * The How to play cards' pictures: the app's own components (Today's scoreboard and trail, the win card,
 * the leaderboard) on sample data. They can't be tapped and screen readers skip them; the card text says it all.
 */

const noop = () => {};

export { SnapDemo } from '@/features/tutorial/snap-demo';

const found = (id: string, points: number, comboPoints: number, minutesAgo: number): Submission => ({
  id: `tutorial-sub-${id}`,
  wordId: id,
  status: 'valid',
  points,
  comboPoints,
  rank: 4,
  confidence: null,
  message: null,
  imageUrl: null,
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

/** Card 1: Today's scoreboard, nothing found yet, counting down to the next words. */
export function HuntDemo() {
  const words = useSampleWords();
  const [daily] = useState<Daily>(() => ({
    date: new Date().toISOString().slice(0, 10),
    nextResetAt: new Date(Date.now() + (5 * 60 + 23) * 60_000).toISOString(),
    words,
  }));
  return (
    <DemoFrame>
      <TodayScoreboard daily={daily} premium={false} />
    </DemoFrame>
  );
}

/** Card 3: the trail with the first two words found and linked, the third one open. */
export function ScoreDemo() {
  const [easy, medium, hard] = useSampleWords();
  const words: DailyWord[] = [
    { ...easy, status: 'found', submission: found(easy.id, MAX_POINTS.easy, 0, 90) },
    {
      ...medium,
      status: 'found',
      submission: found(medium.id, Math.round(MAX_POINTS.medium * 0.92), COMBO_BONUS[0], 30),
    },
    hard,
  ];
  return (
    <DemoFrame>
      {/* Unconstrained here, the trail takes its own minimum height: the smallest layout Today ever shows. */}
      <Trail
        words={words}
        locked
        selectedId={hard.id}
        onSelect={noop}
        openingId={null}
        onHunt={noop}
        shareFor={() => undefined}
        onUnlock={noop}
      />
    </DemoFrame>
  );
}

const player = (id: string, username: string): User => ({
  id: `tutorial-${id}`,
  username,
  displayName: null,
  avatarUrl: null,
  isPremium: false,
  joinedAt: '2026-11-01T12:00:00Z',
});

/** Card 4: a monthly friends board with the reader (their own name and picture) in second place. */
export function FriendsDemo() {
  const { status, user } = useAuth();
  const me = status === 'signedIn' ? user : player('me', 'you');
  const board: LeaderboardEntry[] = [
    { rank: 1, user: player('mia', 'mia'), points: 6420 },
    { rank: 2, user: me, points: 5980 },
    { rank: 3, user: player('leo', 'leo'), points: 5310 },
    { rank: 4, user: player('sam', 'sam'), points: 4870 },
    { rank: 5, user: player('zoe', 'zoe'), points: 3925 },
  ];
  return (
    <DemoFrame>
      <View style={styles.board}>
        <Podium entries={board.slice(0, 3)} myId={me.id} />
        <View>
          {board.slice(3).map((entry, i, rest) => (
            <RankRow key={entry.user.id} entry={entry} first={i === 0} last={i === rest.length - 1} />
          ))}
        </View>
      </View>
    </DemoFrame>
  );
}

const styles = StyleSheet.create({
  board: {
    gap: Spacing.three,
  },
});
