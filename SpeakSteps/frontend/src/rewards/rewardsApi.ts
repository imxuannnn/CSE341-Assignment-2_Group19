import { apiFetch } from '../lib/api.ts';
import { fetchWithCache } from '../offline/dashboardExtras.ts';

export interface RewardHistoryItem {
  id: string;
  activityRef: string;
  activityTitle: string;
  points: number;
  reason: string;
  badgeAwarded: string | null;
  createdAt: string;
}

export interface BadgeInfo {
  name: string;
  description: string;
}

export interface RewardSummary {
  studentId: string;
  stars: number;
  completions: number;
  pointsPerActivity: number;
  earnedBadges: BadgeInfo[];
  lockedBadges: BadgeInfo[];
  recent: RewardHistoryItem[];
}

export interface AwardResponse {
  transaction: RewardHistoryItem;
  stars: number;
  badges: string[];
  newBadges: string[];
  duplicate: boolean;
}

export const rewardsApi = {
  /** Reads the summary (network first, IndexedDB `dashboardCache` when offline). */
  loadSummary: (studentId: string, token: string) =>
    fetchWithCache<RewardSummary>(studentId, 'rewards', () =>
      apiFetch<RewardSummary>('/api/rewards/summary/me', {}, token),
    ),
  /** Same call M4 will make when an activity is completed. */
  award: (token: string, body: { activityRef: string; activityTitle?: string; completionKey?: string }) =>
    apiFetch<AwardResponse>('/api/rewards/award', { method: 'POST', body: JSON.stringify(body) }, token),
};
