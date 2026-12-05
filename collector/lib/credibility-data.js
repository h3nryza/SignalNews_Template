// Curated reputation data for the SignalNews analysis engine.
//
// Everything here is a HEURISTIC input, not a verdict. The UI always shows the
// reasons behind a score and tells readers to judge for themselves.
//
// INCLUSION BAR
//   * `reputation`     - outlets with an established editorial process, corrections
//                        policy and public track record. Scores are coarse tiers
//                        (about 5 points apart), not rankings. Being absent from the
//                        list means "unknown", never "bad".
//   * `satire`         - sites that openly publish invented stories as comedy.
//   * `lowCredibility` - ONLY domains with well-documented records of fabricating
//                        news, as reported by major fact-checkers (Snopes, PolitiFact,
//                        Full Fact, AFP/Reuters/AP fact-check desks, Africa Check).
//                        Merely partisan, tabloid, contested or ideologically
//                        disagreeable outlets do NOT belong here. When in doubt, leave
//                        it out.
//
// Users extend or override all of this in `feeds.yaml`:
//   credibility:
//     trusted:   [example.org]      # treated as high-credibility (beats built-in lists)
//     untrusted: [example.net]      # treated as low-credibility
//     satire:    [example.com]      # treated as satire
// Domains are registrable hostnames without `www.` (see `domainOf` in analysis.js).

/** Tiered reputation: domain -> base credibility score (0..100). */
export const reputationTiers = {
  'International wires and public broadcasters': {
    'reuters.com': 92, 'apnews.com': 92, 'afp.com': 90,
    'bbc.co.uk': 90, 'bbc.com': 90, 'npr.org': 88, 'pbs.org': 88,
    'dw.com': 86, 'cbc.ca': 86, 'abc.net.au': 86, 'rte.ie': 84, 'nhk.or.jp': 84,
    'france24.com': 84, 'bloomberg.com': 86, 'aljazeera.com': 78, 'euronews.com': 78,
    'rfi.fr': 80, 'vrt.be': 80, 'swissinfo.ch': 82, 'channelnewsasia.com': 78,
    'cbsnews.com': 76, 'nbcnews.com': 76, 'abcnews.go.com': 76, 'cnbc.com': 76, 'cnn.com': 72,
    'itv.com': 74, 'news.sky.com': 76, 'channel4.com': 76, 'cnbcafrica.com': 70,
  },
  'Major newspapers and magazines': {
    'nytimes.com': 84, 'washingtonpost.com': 82, 'theguardian.com': 82, 'ft.com': 86,
    'wsj.com': 84, 'economist.com': 86, 'newyorker.com': 82, 'theatlantic.com': 76,
    'latimes.com': 78, 'thetimes.co.uk': 78, 'telegraph.co.uk': 74, 'independent.co.uk': 72,
    'usatoday.com': 72, 'politico.com': 76, 'axios.com': 78, 'time.com': 76,
    'smh.com.au': 76, 'theage.com.au': 76, 'scmp.com': 72, 'straitstimes.com': 78,
    'thehindu.com': 76, 'japantimes.co.jp': 76, 'irishtimes.com': 80, 'globeandmail.com': 80,
    'foreignaffairs.com': 82, 'foreignpolicy.com': 78,
  },
  'Reputable technology and science press': {
    'nature.com': 94, 'science.org': 94, 'quantamagazine.org': 88, 'scientificamerican.com': 84,
    'newscientist.com': 82, 'technologyreview.com': 84, 'arstechnica.com': 82,
    'wired.com': 78, 'theverge.com': 76, 'techcrunch.com': 72, 'theregister.com': 74,
    'engadget.com': 70, 'cnet.com': 70, 'zdnet.com': 68, 'bleepingcomputer.com': 78,
    'krebsonsecurity.com': 84, 'schneier.com': 86, 'lwn.net': 86, 'simonwillison.net': 78,
    'github.blog': 78, 'infoq.com': 74, 'phys.org': 72, 'sciencedaily.com': 72,
    'space.com': 70, 'arxiv.org': 70, 'thenewstack.io': 66, 'lexfridman.com': 62,
  },
  'South African outlets': {
    'news24.com': 76, 'dailymaverick.co.za': 80, 'groundup.org.za': 84, 'sabcnews.com': 70,
    'businesstech.co.za': 62, 'moneyweb.co.za': 76, 'iol.co.za': 66, 'timeslive.co.za': 74,
    'mg.co.za': 80, 'businessday.co.za': 76, 'citizen.co.za': 64, 'ewn.co.za': 74,
    'fin24.com': 74, 'techcentral.co.za': 72, 'mybroadband.co.za': 66, 'engineeringnews.co.za': 74,
    'health-e.org.za': 78, '702.co.za': 66, 'dailyinvestor.com': 58, 'sundayworld.co.za': 55,
    'thesouthafrican.com': 52, 'capetownetc.com': 55,
  },
  'Fact-checkers': {
    'snopes.com': 86, 'politifact.com': 86, 'fullfact.org': 90, 'africacheck.org': 90,
    'factcheck.org': 90, 'factcheck.afp.com': 88, 'leadstories.com': 82, 'boomlive.in': 80,
    'checkyourfact.com': 70,
  },
};

/** Flat map (domain -> score) built from the tiers above. */
export const reputation = Object.freeze(
  Object.assign({}, ...Object.values(reputationTiers))
);

/**
 * Platforms and aggregators: neutral-ish. Anyone can publish there, so when the item
 * carries `origin` (the linked outlet) that outlet is judged instead.
 */
export const platforms = {
  'youtube.com': 50, 'reddit.com': 48, 'news.ycombinator.com': 52, 'medium.com': 50,
  'substack.com': 50, 'github.com': 62, 'mastodon.social': 50, 'bsky.app': 50,
  'x.com': 40, 'twitter.com': 40, 'facebook.com': 38, 'tiktok.com': 38, 'quora.com': 45,
  'wordpress.com': 50, 'blogspot.com': 48, 'news.google.com': 55, 'dev.to': 52,
  'linkedin.com': 50, 'hnrss.org': 52, 'github.io': 52, 'tumblr.com': 45,
};

/** Default base score by source type when nothing else is known. */
export const typeDefaults = {
  'google-news': 55, hackernews: 50, reddit: 48, mastodon: 48, bluesky: 48,
  youtube: 50, podcast: 55, spotify: 55, github: 62, medium: 50, substack: 50,
};

/** Score for a domain nobody has told us about. */
export const UNKNOWN_SCORE = 58;
export const TRUSTED_SCORE = 88;     // domains in feeds.yaml credibility.trusted
export const UNTRUSTED_SCORE = 15;   // domains in feeds.yaml credibility.untrusted
export const SATIRE_SCORE = 10;
export const LOW_SCORE = 12;

/** Openly satirical sites. */
export const satire = [
  'theonion.com', 'babylonbee.com', 'clickhole.com', 'thebeaverton.com', 'newsthump.com',
  'thedailymash.co.uk', 'waterfordwhispersnews.com', 'reductress.com', 'hardtimes.net',
  'duffelblog.com', 'newsbiscuit.com', 'thespoof.com', 'scrappleface.com',
  'betootaadvocate.com', 'elmundotoday.com', 'der-postillon.com', 'legorafi.fr', 'lercio.it',
  'thelastlineofdefense.org', 'satirewire.com',
];

/**
 * Domains with well-documented records of fabricated news (see inclusion bar above).
 * Several are "fake news" generators that imitate real outlets.
 */
export const lowCredibility = [
  'infowars.com', 'naturalnews.com', 'beforeitsnews.com', 'newspunch.com', 'yournewswire.com',
  'worldnewsdailyreport.com', 'empirenews.net', 'nationalreport.net', 'abcnews.com.co',
  'huzlers.com', 'thedcgazette.com', 'realnewsrightnow.com', 'dailybuzzlive.com',
  'civictribune.com', 'wtoe5news.com', 'denverguardian.com', 'usatoday.com.co',
  'christwire.org',
];

/**
 * Headline lexicon. Each entry: id, kind ('clickbait' | 'sensational'), pattern,
 * weight (credibility points; capped per kind in analysis.js) and a reason template.
 * `{m}` in the label is replaced by the matched text. Matching runs on the title with
 * curly quotes normalised to straight ones.
 */
export const headlineLexicon = [
  // clickbait phrasing
  { id: 'cb-believe', kind: 'clickbait', weight: 14, re: /\byou(?:'ll|\s+will|\s+would|\s+won't|\s+wouldn't)(?:\s+(?:never|not))?\s+believe\b/i },
  { id: 'cb-next', kind: 'clickbait', weight: 12, re: /\bwhat (?:happens|happened|he did|she did|they did) next\b/i },
  { id: 'cb-doctors', kind: 'clickbait', weight: 14, re: /\bdoctors? hate\b/i },
  { id: 'cb-dontwant', kind: 'clickbait', weight: 14, re: /\b(?:don'?t|do not|doesn'?t|does not) want you to (?:know|see)\b/i },
  { id: 'cb-trick', kind: 'clickbait', weight: 12, re: /\b(?:this|one|1)\s+(?:weird |simple |easy |neat )?trick\b/i },
  { id: 'cb-miracle', kind: 'clickbait', weight: 10, re: /\bmiracle (?:cure|pill|fruit|drink|remedy|food)\b/i },
  { id: 'cb-blowmind', kind: 'clickbait', weight: 12, re: /\b(?:blow|blew|blows) your mind\b|\bmind-?blowing\b/i },
  { id: 'cb-neverguess', kind: 'clickbait', weight: 12, re: /\byou(?:'ll| will) never guess\b/i },
  { id: 'cb-mustsee', kind: 'clickbait', weight: 8, re: /\byou (?:need|have|must) to (?:see|watch)\b|\bmust[- ]see\b/i },
  { id: 'cb-cantstop', kind: 'clickbait', weight: 10, re: /\bcan'?t stop (?:watching|laughing|crying|reading)\b/i },
  { id: 'cb-numberwill', kind: 'clickbait', weight: 10, re: /(?:\bnumber \d+|#\d+) (?:will|is going to)\b/i },
  { id: 'cb-listicle', kind: 'clickbait', weight: 8, re: /\b\d{1,2}\s+(?:things|reasons|ways|secrets|tricks|facts|signs|mistakes|photos|celebrities)\s+(?:you|nobody|no one|they|that will|that'll|every)\b/i },
  { id: 'cb-heres', kind: 'clickbait', weight: 6, re: /\bhere'?s (?:why|what) you\b/i },
  { id: 'cb-truth', kind: 'clickbait', weight: 5, re: /\bthe (?:shocking |real |hidden )?truth about\b/i },
  { id: 'cb-bangs', kind: 'clickbait', weight: 8, re: /!{2,}|\?!|!\?|\?{2,}/ },
  // sensational wording
  { id: 'se-shocking', kind: 'sensational', weight: 6, re: /\bshock(?:ing|ingly)\b/i },
  { id: 'se-bombshell', kind: 'sensational', weight: 7, re: /\bbombshell\b/i },
  { id: 'se-explosive', kind: 'sensational', weight: 4, re: /\bexplosive\b/i },
  { id: 'se-destroys', kind: 'sensational', weight: 4, re: /\b(?:destroys|destroyed|obliterates|annihilates|demolishes)\b/i },
  { id: 'se-slams', kind: 'sensational', weight: 3, re: /\b(?:slams|blasts|rips into|eviscerates)\b/i },
  { id: 'se-insane', kind: 'sensational', weight: 5, re: /\b(?:insane|unbelievable|horrifying|jaw-?dropping)\b/i },
  { id: 'se-meltdown', kind: 'sensational', weight: 4, re: /\bmeltdown\b/i },
  { id: 'se-apocalypse', kind: 'sensational', weight: 4, re: /\bapocalyp(?:se|tic)\b/i },
  { id: 'se-bizarre', kind: 'sensational', weight: 3, re: /\bbizarre\b/i },
];

/** Words that are legitimately written in capitals and never count as shouting. */
export const capsAllowlist = new Set([
  'NASA', 'NATO', 'OPEC', 'COVID', 'UNICEF', 'UNESCO', 'ASEAN', 'BRICS', 'FIFA', 'UEFA',
  'NBA', 'NFL', 'NHL', 'MLB', 'IPCC', 'OECD', 'SARS', 'HTML', 'JSON', 'YAML', 'HTTP',
  'HTTPS', 'AWS', 'GDPR', 'CRISPR', 'SASSA', 'ESKOM', 'SARB', 'JSE', 'LIVE', 'UPDATE',
  'BREAKING', 'WATCH', 'VIDEO', 'NEWS', 'OPINION', 'EXCLUSIVE',
]);

/**
 * Extraordinary claims that deserve a second source. Only used when one outlet stands
 * alone and is not itself a highly trusted source.
 */
export const extraordinaryClaims = [
  { id: 'ex-cure', re: /\b(?:cures?|cured) (?:cancer|covid|diabetes|aids|hiv|alzheimer'?s)\b|\bmiracle cure\b/i },
  { id: 'ex-coverup', re: /\bcover-?ups?\b/i },
  { id: 'ex-deepstate', re: /\bdeep state\b|\bcrisis actors?\b|\bfalse flag\b|\bchemtrails?\b|\bmind control\b/i },
  { id: 'ex-hiding', re: /\b(?:they(?:'re| are)|government(?: is)?|elites?(?: are)?) (?:hiding|suppressing|silencing)\b|\bsuppressed (?:study|cure|truth)\b/i },
  { id: 'ex-media', re: /\bmedia (?:won'?t|will not|refuses? to) (?:tell|report|show)\b/i },
  { id: 'ex-baffled', re: /\b(?:scientists|doctors|experts) (?:are )?baffled\b/i },
  { id: 'ex-proven', re: /\b100% (?:proof|proven|guaranteed|safe|effective)\b|\bguaranteed to\b/i },
];

/** Opinion markers. */
export const opinionTitle = /^\s*(?:opinion|op-?ed|column|editorial|commentary|comment|viewpoint|letters?)\s*[:|–—-]|\(opinion\)\s*$|\|\s*opinion\s*$/i;
export const opinionPath = /\/(?:opinions?|op-?eds?|columnists?|columns?|commentisfree|editorials?|commentary|viewpoint)\//i;

/** Titles that start with these are breaking / live coverage. */
export const breakingTitle = /^\s*(?:breaking(?:\s+news)?|live(?:\s+(?:updates?|blog|coverage|report))?|just in|developing(?:\s+story)?)\s*(?:[:|!–—-]|$)|^\s*breaking news\b/i;
