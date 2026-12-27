import type { CarModelId, TimeOfDay, TrackId } from './types';

export interface StoryChapter {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  trackId: TrackId;
  timeOfDay: TimeOfDay;
  totalLaps: number;
  rivalName: string;
  rivalCar: CarModelId;
  rivalColor: string;
  rivalSkillBoost: number;
  objectiveLabel: string;
  targetPosition: number; // e.g., 3 = finish P3 or better
  targetDriftPoints: number;
  targetTopSpeedKmh: number;
  targetOvertakes: number;
  briefingQuote: string;
  victoryQuote: string;
  defeatQuote: string;
  rewardLabel: string;
}

export const STORY_CHAPTERS: StoryChapter[] = [
  {
    id: 'ch1',
    number: 1,
    title: 'First Light at Azure',
    subtitle: 'Prologue · Mediterranean Qualifier',
    trackId: 'coastal',
    timeOfDay: 'golden',
    totalLaps: 2,
    rivalName: 'M. Lindholm · GT3 RS',
    rivalCar: 'gt3',
    rivalColor: '#0284c7',
    rivalSkillBoost: -0.04,
    objectiveLabel: 'Finish Top 3',
    targetPosition: 3,
    targetDriftPoints: 0,
    targetTopSpeedKmh: 0,
    targetOvertakes: 0,
    briefingQuote:
      'Welcome to the grid, Mason. Lindholm thinks rookies fold at the coastal hairpin. Prove you belong up front and claim a podium spot.',
    victoryQuote:
      'Clean lines and zero hesitation. The paddock is talking now — get ready for the mountain pass.',
    defeatQuote:
      'Close, but the field slipped away. Turn on the racing line, brake early into Turn 3, and run it back.',
    rewardLabel: 'Stelvio Pass Unlocked',
  },
  {
    id: 'ch2',
    number: 2,
    title: 'Sideways Symphony',
    subtitle: 'Act I · Highland Drift Trial',
    trackId: 'alpine',
    timeOfDay: 'golden',
    totalLaps: 2,
    rivalName: 'L. Moretti · SF90',
    rivalCar: 'sf90',
    rivalColor: '#dc2626',
    rivalSkillBoost: -0.01,
    objectiveLabel: 'Top 2 + 250 Drift Pts',
    targetPosition: 2,
    targetDriftPoints: 250,
    targetTopSpeedKmh: 0,
    targetOvertakes: 0,
    briefingQuote:
      'Moretti owns the Stelvio switchbacks with pure grip. Break his rhythm — throw the tail out with Space to rack up 250 drift points and finish Top 2.',
    victoryQuote:
      'Pure car control. Every crowd stand along the ridge erupted when you pitched it sideways past the SF90.',
    defeatQuote:
      'Either pace or slide came up short. Hold Space through the sweeping hairpins to build drift score and nitro together.',
    rewardLabel: 'Twilight License Unlocked',
  },
  {
    id: 'ch3',
    number: 3,
    title: 'Twilight Pursuit',
    subtitle: 'Act II · Night Coast Showdown',
    trackId: 'coastal',
    timeOfDay: 'twilight',
    totalLaps: 3,
    rivalName: 'K. Takahashi · 765LT',
    rivalCar: 'lt765',
    rivalColor: '#f97316',
    rivalSkillBoost: 0.015,
    objectiveLabel: 'Win P1 + 250 km/h',
    targetPosition: 1,
    targetDriftPoints: 0,
    targetTopSpeedKmh: 250,
    targetOvertakes: 0,
    briefingQuote:
      'Under the floodlights, Takahashi runs flat out in the 765LT. Hit 250 km/h on the straight with Nitro and take the checkered flag first.',
    victoryQuote:
      'Unbelievable run under the lights. You hit the speed trap wide open and broke the 765LT. One chapter remains.',
    defeatQuote:
      'Takahashi held the lead through the chicane. Save your Nitro for the straightaway exit and hunt down P1.',
    rewardLabel: 'Championship Final Unlocked',
  },
  {
    id: 'ch4',
    number: 4,
    title: 'Apex Finale',
    subtitle: 'Act III · Grand Championship',
    trackId: 'alpine',
    timeOfDay: 'twilight',
    totalLaps: 3,
    rivalName: 'All-Star Grid',
    rivalCar: 'lt765',
    rivalColor: '#eab308',
    rivalSkillBoost: 0.03,
    objectiveLabel: 'Win P1 + 2 Overtakes',
    targetPosition: 1,
    targetDriftPoints: 0,
    targetTopSpeedKmh: 0,
    targetOvertakes: 2,
    briefingQuote:
      'Everything comes down to three laps under the alpine twilight. Every rival is pushing at peak pace. Slice through the pack and claim the Apex Crown.',
    victoryQuote:
      'History made! You conquered the coast, the highlands, and the fastest grid on earth. Champion of Apex Circuit.',
    defeatQuote:
      'So close to the crown. Keep your exits sharp, let ABS stabilize the heavy stops, and take the finale.',
    rewardLabel: 'Apex Circuit Champion',
  },
];

export interface StoryProgress {
  completedIds: string[];
  bestPositions: Record<string, number>;
}

const STORY_STORAGE_KEY = 'apex_story_progress_v1';

export function loadStoryProgress(): StoryProgress {
  try {
    const raw = localStorage.getItem(STORY_STORAGE_KEY);
    if (!raw) return { completedIds: [], bestPositions: {} };
    const parsed = JSON.parse(raw) as Partial<StoryProgress>;
    return {
      completedIds: Array.isArray(parsed.completedIds) ? parsed.completedIds : [],
      bestPositions: parsed.bestPositions && typeof parsed.bestPositions === 'object' ? parsed.bestPositions : {},
    };
  } catch {
    return { completedIds: [], bestPositions: {} };
  }
}

export function saveStoryChapterResult(
  chapterId: string,
  position: number,
  passed: boolean,
): StoryProgress {
  const prog = loadStoryProgress();
  const prevBest = prog.bestPositions[chapterId];
  if (prevBest === undefined || position < prevBest) {
    prog.bestPositions[chapterId] = position;
  }
  if (passed && !prog.completedIds.includes(chapterId)) {
    prog.completedIds.push(chapterId);
  }
  try {
    localStorage.setItem(STORY_STORAGE_KEY, JSON.stringify(prog));
  } catch {
    // ignore storage quota errors
  }
  return prog;
}

export function isChapterUnlocked(chapterNumber: number, progress: StoryProgress): boolean {
  if (chapterNumber <= 1) return true;
  const prev = STORY_CHAPTERS.find((c) => c.number === chapterNumber - 1);
  return prev ? progress.completedIds.includes(prev.id) : true;
}

export function evaluateChapterObjective(
  chapter: StoryChapter,
  stats: { position: number; driftPoints: number; topSpeedKmh: number; overtakes: number },
): { passed: boolean; checklist: Array<{ label: string; done: boolean }> } {
  const checklist: Array<{ label: string; done: boolean }> = [
    {
      label: `Finish P${chapter.targetPosition} or better (P${stats.position})`,
      done: stats.position <= chapter.targetPosition,
    },
  ];
  if (chapter.targetDriftPoints > 0) {
    checklist.push({
      label: `${chapter.targetDriftPoints}+ Drift Pts (${stats.driftPoints})`,
      done: stats.driftPoints >= chapter.targetDriftPoints,
    });
  }
  if (chapter.targetTopSpeedKmh > 0) {
    checklist.push({
      label: `${chapter.targetTopSpeedKmh}+ km/h Peak (${stats.topSpeedKmh})`,
      done: stats.topSpeedKmh >= chapter.targetTopSpeedKmh,
    });
  }
  if (chapter.targetOvertakes > 0) {
    checklist.push({
      label: `${chapter.targetOvertakes}+ Overtakes (${stats.overtakes})`,
      done: stats.overtakes >= chapter.targetOvertakes,
    });
  }
  return {
    passed: checklist.every((item) => item.done),
    checklist,
  };
}
