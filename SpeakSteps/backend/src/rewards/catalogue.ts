export type BadgeCategoryKey =
  | 'first_steps'
  | 'practice_consistency'
  | 'pronunciation_exploration'
  | 'learning_activities'
  | 'special';

export type BadgeLevel = 'One-time' | 'Bronze' | 'Silver' | 'Gold';
export type StreakLevel = 'None' | 'Bronze' | 'Silver' | 'Gold';

export interface BadgeLevelSpec {
  level: BadgeLevel;
  target: number;
  conditionText: string;
}

export interface BadgeDefinition {
  key: string;
  name: string;
  category: BadgeCategoryKey;
  categoryLabel: string;
  levels: BadgeLevelSpec[];
  note?: string;
}

export const BADGE_CATEGORY_LABELS: Record<BadgeCategoryKey, string> = {
  first_steps: 'First Steps & Participation',
  practice_consistency: 'Practice & Consistency',
  pronunciation_exploration: 'Pronunciation & Word Exploration',
  learning_activities: 'Learning Activity Achievements',
  special: 'Special Achievement',
};

export const BADGE_CATALOGUE: BadgeDefinition[] = [
  // A. First Steps & Participation
  {
    key: 'first_word',
    name: 'First Word',
    category: 'first_steps',
    categoryLabel: BADGE_CATEGORY_LABELS.first_steps,
    levels: [
      {
        level: 'One-time',
        target: 1,
        conditionText: 'Complete the first pronunciation activity.',
      },
    ],
  },
  {
    key: 'brave_speaker',
    name: 'Brave Speaker',
    category: 'first_steps',
    categoryLabel: BADGE_CATEGORY_LABELS.first_steps,
    levels: [
      {
        level: 'One-time',
        target: 1,
        conditionText: 'Submit the first pronunciation recording.',
      },
    ],
  },
  {
    key: 'star_listener',
    name: 'Star Listener',
    category: 'first_steps',
    categoryLabel: BADGE_CATEGORY_LABELS.first_steps,
    levels: [
      {
        level: 'Bronze',
        target: 3,
        conditionText: 'Listen to reference audio in 3 different activities.',
      },
      {
        level: 'Silver',
        target: 10,
        conditionText: 'Listen to reference audio in 10 different activities.',
      },
      {
        level: 'Gold',
        target: 20,
        conditionText: 'Listen to reference audio in 20 different activities.',
      },
    ],
  },
  {
    key: 'happy_learner',
    name: 'Happy Learner',
    category: 'first_steps',
    categoryLabel: BADGE_CATEGORY_LABELS.first_steps,
    levels: [
      {
        level: 'Bronze',
        target: 5,
        conditionText: 'Participate in 5 learning sessions.',
      },
      {
        level: 'Silver',
        target: 10,
        conditionText: 'Participate in 10 learning sessions.',
      },
      {
        level: 'Gold',
        target: 20,
        conditionText: 'Participate in 20 learning sessions.',
      },
    ],
  },

  // B. Practice & Consistency
  {
    key: 'practice_hero',
    name: 'Practice Hero',
    category: 'practice_consistency',
    categoryLabel: BADGE_CATEGORY_LABELS.practice_consistency,
    levels: [
      {
        level: 'Bronze',
        target: 10,
        conditionText: 'Complete 10 practice attempts.',
      },
      {
        level: 'Silver',
        target: 25,
        conditionText: 'Complete 25 practice attempts.',
      },
      {
        level: 'Gold',
        target: 50,
        conditionText: 'Complete 50 practice attempts.',
      },
    ],
  },
  {
    key: 'steady_steps',
    name: 'Steady Steps',
    category: 'practice_consistency',
    categoryLabel: BADGE_CATEGORY_LABELS.practice_consistency,
    levels: [
      {
        level: 'Bronze',
        target: 3,
        conditionText: 'Practise on 3 different days.',
      },
      {
        level: 'Silver',
        target: 7,
        conditionText: 'Practise on 7 different days.',
      },
      {
        level: 'Gold',
        target: 14,
        conditionText: 'Practise on 14 different days.',
      },
    ],
    note: 'Counts total different practice days, whether consecutive or not.',
  },
  {
    key: 'never_give_up',
    name: 'Never Give Up',
    category: 'practice_consistency',
    categoryLabel: BADGE_CATEGORY_LABELS.practice_consistency,
    levels: [
      {
        level: 'Bronze',
        target: 1,
        conditionText: 'Retry 1 target word after receiving feedback.',
      },
      {
        level: 'Silver',
        target: 3,
        conditionText: 'Retry 3 different target words after feedback.',
      },
      {
        level: 'Gold',
        target: 5,
        conditionText: 'Retry 5 different target words after feedback.',
      },
    ],
  },
  {
    key: 'goal_getter',
    name: 'Goal Getter',
    category: 'practice_consistency',
    categoryLabel: BADGE_CATEGORY_LABELS.practice_consistency,
    levels: [
      {
        level: 'Bronze',
        target: 1,
        conditionText: 'Achieve 1 individual learning goal.',
      },
      {
        level: 'Silver',
        target: 3,
        conditionText: 'Achieve 3 individual learning goals.',
      },
      {
        level: 'Gold',
        target: 5,
        conditionText: 'Achieve 5 individual learning goals.',
      },
    ],
  },

  // C. Pronunciation & Word Exploration
  {
    key: 'sound_detective',
    name: 'Sound Detective',
    category: 'pronunciation_exploration',
    categoryLabel: BADGE_CATEGORY_LABELS.pronunciation_exploration,
    levels: [
      {
        level: 'Bronze',
        target: 5,
        conditionText: 'Practise 5 different target words.',
      },
      {
        level: 'Silver',
        target: 10,
        conditionText: 'Practise 10 different target words.',
      },
      {
        level: 'Gold',
        target: 20,
        conditionText: 'Practise 20 different target words.',
      },
    ],
  },
  {
    key: 'word_collector',
    name: 'Word Collector',
    category: 'pronunciation_exploration',
    categoryLabel: BADGE_CATEGORY_LABELS.pronunciation_exploration,
    levels: [
      {
        level: 'Bronze',
        target: 5,
        conditionText: 'Complete activities for 5 different target words.',
      },
      {
        level: 'Silver',
        target: 10,
        conditionText: 'Complete activities for 10 different target words.',
      },
      {
        level: 'Gold',
        target: 20,
        conditionText: 'Complete activities for 20 different target words.',
      },
    ],
  },
  {
    key: 'sound_explorer',
    name: 'Sound Explorer',
    category: 'pronunciation_exploration',
    categoryLabel: BADGE_CATEGORY_LABELS.pronunciation_exploration,
    levels: [
      {
        level: 'Bronze',
        target: 3,
        conditionText: 'Practise 3 different phonemes.',
      },
      {
        level: 'Silver',
        target: 6,
        conditionText: 'Practise 6 different phonemes.',
      },
      {
        level: 'Gold',
        target: 10,
        conditionText: 'Practise 10 different phonemes.',
      },
    ],
  },
  {
    key: 'voice_champion',
    name: 'Voice Champion',
    category: 'pronunciation_exploration',
    categoryLabel: BADGE_CATEGORY_LABELS.pronunciation_exploration,
    levels: [
      {
        level: 'Bronze',
        target: 1,
        conditionText: 'Achieve an individual pronunciation goal for 1 target word.',
      },
      {
        level: 'Silver',
        target: 3,
        conditionText: 'Achieve individual pronunciation goals for 3 target words.',
      },
      {
        level: 'Gold',
        target: 5,
        conditionText: 'Achieve individual pronunciation goals for 5 target words.',
      },
    ],
    note: 'Uses teacher-configured individual pronunciation goals per student/word.',
  },

  // D. Learning Activity Achievements
  {
    key: 'activity_finisher',
    name: 'Activity Finisher',
    category: 'learning_activities',
    categoryLabel: BADGE_CATEGORY_LABELS.learning_activities,
    levels: [
      {
        level: 'Bronze',
        target: 5,
        conditionText: 'Complete 5 assigned activities.',
      },
      {
        level: 'Silver',
        target: 10,
        conditionText: 'Complete 10 assigned activities.',
      },
      {
        level: 'Gold',
        target: 20,
        conditionText: 'Complete 20 assigned activities.',
      },
    ],
  },
  {
    key: 'learning_champion',
    name: 'Learning Champion',
    category: 'learning_activities',
    categoryLabel: BADGE_CATEGORY_LABELS.learning_activities,
    levels: [
      {
        level: 'Bronze',
        target: 1,
        conditionText: 'Complete 1 assigned learning plan.',
      },
      {
        level: 'Silver',
        target: 3,
        conditionText: 'Complete 3 assigned learning plans.',
      },
      {
        level: 'Gold',
        target: 5,
        conditionText: 'Complete 5 assigned learning plans.',
      },
    ],
  },
  {
    key: 'learning_explorer',
    name: 'Learning Explorer',
    category: 'learning_activities',
    categoryLabel: BADGE_CATEGORY_LABELS.learning_activities,
    levels: [
      {
        level: 'Bronze',
        target: 2,
        conditionText: 'Complete activities from 2 different categories.',
      },
      {
        level: 'Silver',
        target: 4,
        conditionText: 'Complete activities from 4 different categories.',
      },
      {
        level: 'Gold',
        target: 6,
        conditionText: 'Complete activities from 6 different categories.',
      },
    ],
  },

  // E. Special Achievement
  {
    key: 'comeback_star',
    name: 'Comeback Star',
    category: 'special',
    categoryLabel: BADGE_CATEGORY_LABELS.special,
    levels: [
      {
        level: 'One-time',
        target: 1,
        conditionText: 'Return to practising after missing a scheduled practice week.',
      },
    ],
    note: 'Celebrates returning to learning without penalty.',
  },
  {
    key: 'superstar',
    name: 'Superstar',
    category: 'special',
    categoryLabel: BADGE_CATEGORY_LABELS.special,
    levels: [
      {
        level: 'One-time',
        target: 10,
        conditionText: 'Collect 10 different badge achievements.',
      },
    ],
  },
];

export interface StreakLevelSpec {
  level: Exclude<StreakLevel, 'None'>;
  title: string;
  weeksRequired: number;
  description: string;
}

export const STREAK_LEVELS: StreakLevelSpec[] = [
  {
    level: 'Bronze',
    title: 'Bronze – Getting Started',
    weeksRequired: 1,
    description: 'Meet the weekly practice goal for 1 consecutive week.',
  },
  {
    level: 'Silver',
    title: 'Silver – Steady Learner',
    weeksRequired: 4,
    description: 'Meet the weekly practice goal for 4 consecutive weeks.',
  },
  {
    level: 'Gold',
    title: 'Gold – Practice Champion',
    weeksRequired: 8,
    description: 'Meet the weekly practice goal for 8 consecutive weeks.',
  },
];
