export interface Span {
  start: number;
  end: number;
  text: string;
}

export interface Turn {
  id: string;
  speaker: string;
  body: string;
}

export interface Transcript {
  id: string;
  title: string;
  collection: string;
  locale: 'zh-Hans' | 'zh-Hant' | 'mixed';
  turns: Turn[];
}

export type TermKind = 'material' | 'process' | 'motif' | 'tool' | 'product';

export interface Sense {
  id: string;
  label: string;
  kind: TermKind;
  forms: string[];
  positive: string[];
  negative: string[];
  collections: string[];
}

export interface Glossary {
  version: string;
  senses: Sense[];
}

export interface Match {
  form: Span;
  norm: string;
  candidates: string[];
}

export interface Reason {
  cue: Span;
  delta: number;
  source: 'near' | 'collection' | 'speaker-turn';
}

export interface ScoredSense {
  id: string;
  score: number;
  reasons: Reason[];
}

export interface Mention extends Match {
  id: string;
  status: 'resolved' | 'ambiguous' | 'unattested';
  sense?: string;
  ranked: ScoredSense[];
  clause: Span;
}

export type Assertion = 'affirmed' | 'denied' | 'uncertain' | 'question';
export type Attribution = 'self' | 'reported' | 'unresolved';

export interface Claim {
  id: string;
  mention: string;
  term: Span;
  context: Span;
  sense?: string;
  assertion: Assertion;
  attribution: Attribution;
  speaker: string;
  attributedTo?: string;
  cue?: Span;
  link?: Span;
}

export interface AnnotatedTurn extends Turn {
  mentions: Mention[];
  claims: Claim[];
}

export interface Edition {
  source: Transcript;
  glossary: string;
  glossaryDigest: string;
  fingerprint: string;
  turns: AnnotatedTurn[];
}

export type Operation = 'bind' | 'exclude' | 'assertion' | 'attribution';
export interface Decision {
  id: string;
  edition: string;
  turn: string;
  mention: string;
  operation: Operation;
  span: Span;
  value: string;
  reviewer: string;
  reason: string;
  supersedes?: string;
}

export interface EffectiveClaim extends Claim {
  excluded: boolean;
  decisions: string[];
}
