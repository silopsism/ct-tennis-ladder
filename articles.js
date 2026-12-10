// News articles for the homepage: match reports and the like, newest first. Each one:
//   id      a short name, unique
//   date    the day it's about (YYYY-MM-DD)
//   kind    the small label above the headline, e.g. 'Match report'
//   title   the headline
//   line    the line under the headline (the score, who moved)
//   match   optional: 'date~winner~loser', so the line links to that result
//   body    the paragraphs, as plain text
window.Articles = [
  {
    id: 'noah-julien-2026-12-08', date: '2026-12-08', kind: 'Match report',
    title: 'Noah: “I can hold my own against anyone”',
    line: 'Noah beat Julien 6-2 6-4 · Noah moves up to #21',
    match: '2026-12-08~noah-s~julien-g',
    body: [
      "Claremont's courts usually give some protection from the wind. In December and January, though, conditions are difficult all over Cape Town. Members will be glad to know it is even worse at other clubs.",
      "Julien is known for his accuracy and solid technique, both of which work best when the ball goes roughly where it was sent. On Tuesday it mostly didn't, and he had trouble with the conditions. He wasn't having it as an excuse, though.",
      '“It’s not the wind, it’s the player,” said Julien.',
      'Noah coped better, if not entirely. He was able to rally for longer, and when the wind held a ball up short, he was there to hit it for a winner. He had his own trouble with the ball moving around so much, particularly into the body. The Plumstead league player was also frustrated by the few times he netted the tape.',
      "Noah took the first set 6-2. As Julien got closer in the second, Noah's mind went back to a recent Cape Town league match, where his opponent came from 5-1 down to take the second set from him. He kept thinking about it all the way to 6-4, and was relieved to get over the line.",
      'Noah is feeling confident and is looking up the table after moving up a position already. He is keeping an eye on the teenage opposition, feeling that he prefers to play against attacking players.',
      '“I feel I can hold my own against anyone,” said Noah, after enquiring about a few names ahead of him on the table.',
      'Closing this one out should help his confidence in finishing off ladder matches from here. The wind, meanwhile, is expected back tomorrow.',
    ],
  },
  {
    id: 'paul-kevin-2026-12-07', date: '2026-12-07', kind: 'Match report',
    title: 'Paul takes his Claremont captain down',
    line: 'Paul beat Kevin 6-2 5-7 [11-9] · Paul moves up a place',
    match: '2026-12-07~paul-coetzee~kevin-reed',
    body: [
      'Paul came out of the gates with intent, raising the intensity early to unsettle Kevin. It worked: early frustrations with his serve led to some tentative second serves and a higher number of unforced errors. Paul took the first set a comfortable 6-2.',
      "The second set was a battle: nine of its twelve games were breaks of serve. It also had the point of the match. Paul ran Kevin from side to side several times, seemingly waiting for him to give up. Kevin didn't. The left-hander ended the point with a cross-court backhand, which Paul let go and was dismayed to see drop on the line. It was followed by a huge “YES, Kevin!” from Kevin.",
      '“I was waiting for you to give up,” said Paul.',
      'Kevin took the set 7-5. With the light going, the two agreed to settle it with a 10-point match tie-break. The official rules say this has to be agreed at the start of the match.',
      '“If Fin finds out, we know who snitched,” said Kevin.',
      'The tie-break carried on the intensity of the second set, and could have gone either way until Paul finally took it 11-9.',
      'Both are looking forward to regular challenge matches through the year, and the four-week countdown to the return challenge is already on.',
    ],
  },
];
