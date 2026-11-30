/* Stormline: story, chapters and interludes. Works in the browser (globalThis.StormStory) and in Node (require). */
(function (root) {
  const CAST = {
    mara: { name: 'Mara Quill', role: 'Lab director, on the radio from base' },
    ezra: { name: 'Ezra Pike', role: 'Garage owner, keeps the van alive' },
    juno: { name: 'Juno Castellanos', role: 'Leads the rival SkyFeed Media crew' },
    ada: { name: 'Mayor Ada Brennick', role: 'Mayor of Kessel Flats' },
  };

  // Objective types: dp, photo(grade), probeHit, tag, confirm, beatRival, hullAbove, wandererHit, extract
  const CHAPTERS = [
    {
      id: 1, title: 'First Season', subtitle: 'Learn the ropes on the Halden Plains',
      brief: [
        ['mara', 'Morning, crew. Welcome to Lantern Storm Lab. Our grant runs out in eight storms, so every reading counts.'],
        ['mara', 'A small cell is forming west of Kessel Flats. Radar, sweep it and tag the hook. Photographer, get me one good shot.'],
        ['ezra', 'And bring my van back in one piece. Shelters are the flags on the map.'],
      ],
      objectives: [{ type: 'tag', n: 1 }, { type: 'photo', n: 1, grade: 'C' }, { type: 'extract' }],
      storms: 1, maxStorms: 1, ef: [0, 1], time: 360, mods: [],
    },
    {
      id: 2, title: 'The Dryline', subtitle: 'Two storms fire along the dryline',
      brief: [
        ['mara', 'The dryline is lighting up. Two cells today, stronger than yesterday.'],
        ['mara', 'Probe Tech, this is your day. Park in the path, arm a probe, and get out of the way.'],
      ],
      objectives: [{ type: 'dp', n: 160 }, { type: 'probeHit', n: 1 }, { type: 'extract' }],
      storms: 1, maxStorms: 2, ef: [0, 2], time: 420, mods: [],
    },
    {
      id: 3, title: 'Hail Alley', subtitle: 'Big hail, broken glass, short tempers',
      brief: [
        ['ezra', 'Forecast says hail the size of oranges. Mechanic, keep the windshield and dish patched.'],
        ['mara', 'I need 220 data points, and the van has to come home above 30 percent.'],
      ],
      objectives: [{ type: 'dp', n: 220 }, { type: 'confirm', n: 2 }, { type: 'hullAbove', n: 30 }, { type: 'extract' }],
      storms: 2, maxStorms: 2, ef: [1, 2], time: 420, mods: ['hail'], unlockPaint: 'green',
    },
    {
      id: 4, title: 'SkyFeed', subtitle: 'A rival crew wants your intercept',
      brief: [
        ['juno', 'Hey, science kids. SkyFeed Media is chasing today. Try to keep up.'],
        ['mara', 'Juno sells footage, we save lives. Beat them to a direct probe hit.'],
      ],
      objectives: [{ type: 'beatRival' }, { type: 'dp', n: 240 }, { type: 'extract' }],
      storms: 1, maxStorms: 2, ef: [1, 3], time: 450, mods: ['rival'],
    },
    {
      id: 5, title: 'Night Shift', subtitle: 'Chasing in the dark',
      brief: [
        ['mara', 'The storms waited for sunset. You will not see them until they are close.'],
        ['ezra', 'Spotter, you are our eyes tonight. Lightning is your friend.'],
      ],
      objectives: [{ type: 'confirm', n: 3 }, { type: 'dp', n: 260 }, { type: 'extract' }],
      storms: 1, maxStorms: 2, ef: [1, 3], time: 450, mods: ['night'],
    },
    {
      id: 6, title: 'High Water', subtitle: 'Flooded roads cut the plains apart',
      brief: [
        ['ada', 'Half the county roads are under water. Please be careful out there.'],
        ['mara', 'Navigator, scout the roads before the driver commits. I want two B-grade photos.'],
      ],
      objectives: [{ type: 'photo', n: 2, grade: 'B' }, { type: 'dp', n: 280 }, { type: 'extract' }],
      storms: 2, maxStorms: 2, ef: [1, 3], time: 450, mods: ['flood'], unlockPaint: 'purple',
    },
    {
      id: 7, title: 'Twin Cells', subtitle: 'Two tornado makers at once',
      brief: [
        ['mara', 'Two supercells, side by side. Split your attention, not your crew.'],
        ['juno', 'Truce for today? No? Fine. See you out there.'],
      ],
      objectives: [{ type: 'probeHit', n: 2 }, { type: 'dp', n: 360 }, { type: 'extract' }],
      storms: 2, maxStorms: 3, ef: [2, 3], time: 480, mods: ['rival', 'hail'],
    },
    {
      id: 8, title: 'The Wanderer', subtitle: 'The storm that has been circling all season',
      brief: [
        ['mara', 'It is here. The long-track monster we have tracked all season. We call it the Wanderer.'],
        ['ada', 'It is heading for Kessel Flats. If your data can warn us early, people get to their cellars in time.'],
        ['mara', 'Put a probe in its path, get 500 points of data, and come home. All of you.'],
      ],
      objectives: [{ type: 'wandererHit' }, { type: 'dp', n: 500 }, { type: 'extract' }],
      storms: 1, maxStorms: 2, ef: [3, 5], time: 540, mods: ['wanderer', 'hail'],
    },
  ];

  // Interludes after a chapter: a crew vote. Effects: money, trust (affects ending), rival boldness.
  const INTERLUDES = {
    1: { text: 'Ezra found a box of old radar parts in the barn. He can fit them, or sell them.',
      options: [{ label: 'Fit them (Radar dish +1)', fx: { upgrade: 'dish' } }, { label: 'Sell them (+$500)', fx: { money: 500 } }] },
    2: { text: 'A local TV station wants your probe footage for the evening news.',
      options: [{ label: 'Share it free, warn the town (+trust)', fx: { trust: 1 } }, { label: 'Sell it (+$700)', fx: { money: 700 } }] },
    3: { text: 'Juno from SkyFeed offers to buy your hail data before anyone else sees it.',
      options: [{ label: 'Refuse, publish it openly (+trust)', fx: { trust: 1 } }, { label: 'Take the deal (+$1000, SkyFeed gets bolder)', fx: { money: 1000, rival: 1 } }] },
    4: { text: 'Kessel Flats school asks the crew to visit and teach storm safety.',
      options: [{ label: 'Visit the school (+trust)', fx: { trust: 1 } }, { label: 'Spend the day on the van (Armor +1)', fx: { upgrade: 'armor' } }] },
    5: { text: 'A farmer lost her barn last night and asks for help clearing debris.',
      options: [{ label: 'Help her (+trust)', fx: { trust: 1 } }, { label: 'Keep chasing, there is a grant report due (+$600)', fx: { money: 600 } }] },
    6: { text: 'Mara wants to test a new siren trigger using your data. It may fail in public.',
      options: [{ label: 'Run the test (+trust)', fx: { trust: 1 } }, { label: 'Wait, upgrade the probes instead (Probes +1)', fx: { upgrade: 'probes' } }] },
    7: { text: 'The Wanderer is forming. Juno offers to share SkyFeed radar for the final chase.',
      options: [{ label: 'Accept, work together (+trust, no rival)', fx: { trust: 1, noRival: 1 } }, { label: 'Decline, do it ourselves (+$800)', fx: { money: 800 } }] },
  };

  const ENDINGS = {
    best: { title: 'The Sirens of Kessel Flats', text: 'Your data built the warning network. When the next monster came, the sirens sounded twenty minutes early and every family in Kessel Flats made it to shelter. Lantern Storm Lab got funded for ten more years.' },
    good: { title: 'A Season Well Spent', text: 'The Wanderer missed the town by a mile, and your readings proved the warning system works. The grant is renewed for one more season. There is a lot left to chase.' },
    hard: { title: 'Lessons in the Wind', text: 'You made it home, but the data was thin. The town got lucky this time. Mara pins your best photo to the wall and starts writing a new grant.' },
  };

  const STORM_NAMES = ['Cell Alder', 'Cell Birch', 'Cell Cedar', 'Cell Dogwood', 'Cell Elm', 'Cell Fir', 'Cell Hazel', 'Cell Juniper', 'Cell Larch', 'Cell Maple', 'Cell Oak', 'Cell Rowan', 'Cell Sumac', 'Cell Willow'];
  const TOWN_NAMES = ['Kessel Flats', 'Dunmore', 'Pell Crossing', 'Arvid', 'Coldwater', 'Haskett'];

  const api = { CAST, CHAPTERS, INTERLUDES, ENDINGS, STORM_NAMES, TOWN_NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StormStory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
