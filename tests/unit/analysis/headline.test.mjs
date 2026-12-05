import test from 'node:test';
import assert from 'node:assert/strict';
import { headlineSignals } from '../../../collector/lib/analysis.js';

const BAIT = [
  ["You won't believe what this city did to its mayor", 'clickbait'],
  ['What happens next will shock you', 'clickbait'],
  ['Doctors hate this one trick to lose weight', 'clickbait'],
  ["The cure they don't want you to know about", 'clickbait'],
  ['This miracle cure erases wrinkles overnight', 'clickbait'],
  ['Celebrity reveal!!! Fans go wild', 'clickbait'],
  ['Is the world ending?!', 'clickbait'],
  ['7 things you never knew about your phone', 'clickbait'],
];
for (const [t] of BAIT) {
  test(`clickbait detected: ${t}`, () => {
    const s = headlineSignals(t);
    assert.ok(s.clickbaitScore >= 6, `${t} -> ${s.clickbaitScore}`);
    assert.ok(s.clickbait.length > 0);
  });
}

test('sensational wording and shouting detected', () => {
  assert.ok(headlineSignals('Shocking bombshell rocks parliament').sensationalScore >= 4);
  assert.ok(headlineSignals('SENATOR DESTROYS REPORTER in tense exchange').sensationalScore >= 4);
  assert.ok(headlineSignals('Pundit slams minister, destroys argument').sensationalScore >= 4);
});

const NEUTRAL = [
  'Reserve Bank holds interest rate at 8.25% amid inflation concerns',
  'Eskom suspends load shedding as generation recovers',
  'NASA confirms Artemis launch window for March',
  'UK inflation falls to 3.2% in November',
  'Scientists map the largest known gene regulatory network',
  'How the new tax rules affect small businesses',
  'Apple releases iOS 19.2 with security fixes',
  'Five things to know about the Budget',
  'Court rules on appeal in extradition case',
  'Rand strengthens against dollar after US data',
  'The title race: what to watch this weekend',
  'UN Security Council meets on Sudan ceasefire',
  'FBI and NATO officials discuss cyber threat',
  'Why do cats purr? A new study explains',
  'Lakers beat Celtics 112-104 in overtime',
  'Government slams brakes on new fuel levy',
  "Minister defends budget in parliament",
];
for (const t of NEUTRAL) {
  test(`neutral headline not flagged: ${t}`, () => {
    const s = headlineSignals(t);
    assert.ok(s.clickbaitScore < 6, `clickbait ${s.clickbaitScore}`);
    assert.ok(s.sensationalScore < 4, `sensational ${s.sensationalScore}`);
    assert.equal(s.claims.length, 0);
  });
}

test('opinion, breaking and claims', () => {
  assert.equal(headlineSignals('Opinion: Why we need a new energy plan').opinion, true);
  assert.equal(headlineSignals('Op-Ed - the budget is a mirage').opinion, true);
  assert.equal(headlineSignals('Column: small wins').opinion, true);
  assert.equal(headlineSignals('Budget review', { url: 'https://x.test/opinion/budget-review' }).opinion, true);
  assert.equal(headlineSignals('Budget review').opinion, false);
  assert.equal(headlineSignals('Breaking: Parliament dissolved').breaking, true);
  assert.equal(headlineSignals('LIVE: Budget speech updates').breaking, true);
  assert.equal(headlineSignals('Live Nation to raise ticket fees').breaking, false);
  assert.equal(headlineSignals('Breaking Bad spin-off confirmed').breaking, false);
  assert.ok(headlineSignals('Government cover-up of miracle cure revealed').claims.length >= 1);
});

test('junk titles do not throw', () => {
  for (const t of [null, undefined, '', 5, {}, '   ']) assert.doesNotThrow(() => headlineSignals(t));
});

test('house-style capitalised kickers and publisher tags are not shouting', () => {
  // seen in live Daily Maverick / Google News data: 16 of 40 trusted headlines were flagged sensational
  for (const t of [
    'INCLUSIVE REFORM: Land, power and the unfinished promise of South Africa’s future',
    'DRAGON CITY: Joburg community up in arms over 50-year mall lease on former green belt',
    'LEVEL 2: Joburg’s water restrictions aren’t being enforced while JMPD, Joburg Water at odds',
    'NATIONAL SECURITY: SA’s double battle: The threats within and global thugs ignoring border',
    'Report: Trump weighs replacing Defense Secretary Hegseth | NHK WORLD-JAPAN News',
    'Senators press chip chief on export curbs - BBC NEWS',
  ]) {
    const s = headlineSignals(t);
    assert.equal(s.sensationalScore, 0, `${t} -> ${JSON.stringify(s.sensational)}`);
  }
  // real shouting still counts, with or without a kicker
  assert.ok(headlineSignals('SENATOR DESTROYS REPORTER in tense exchange').sensationalScore >= 4);
  assert.ok(headlineSignals('OPINION: MINISTER LIES ABOUT THE ECONOMY AGAIN').sensationalScore > 0);
  assert.ok(headlineSignals('THE WHOLE HEADLINE IS SHOUTED AT YOU').sensationalScore >= 5);
});
