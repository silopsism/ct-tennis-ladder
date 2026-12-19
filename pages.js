// The fixed pages: About, Rules, Join and Credits. Wording is a first draft for Fin to change.
// Each page is a function of the ladder's settings, so the Director's name and numbers stay in one place.
window.Pages = (() => {
  const wa = (s, text) => `https://wa.me/${s.directorWhatsApp}?text=${encodeURIComponent(text)}`;
  const phone = s => {
    const n = String(s.directorWhatsApp || '');
    return n.startsWith('27') ? `0${n.slice(2, 4)} ${n.slice(4, 7)} ${n.slice(7)}` : n;
  };
  const first = s => (s.director || '').split(' ')[0];
  const bank = `<div class="bank"><p class="kicker">Visitor pass payments</p><p><b>Claremont Tennis Club</b><br>Standard Bank · Current Account <b>071855033</b> · Universal Branch Code <b>051001</b></p></div>`;
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ---------- the Director's own pages, from the sheet ----------
  // The About, Join and How it Works tabs hold plain text, one paragraph per row with blank rows between, so
  // nothing needs formatting in the sheet. The page is laid out from the words themselves:
  //   the first row is the page title;
  //   a short line in Title Case with no full stop is a heading (a sub-heading if it ends in ":"), and
  //   "1. Something" is a numbered step;
  //   "Label In Title Case: the rest" shows the label in bold;
  //   after a line ending in ":", the "Label: text" lines and short lines that follow become a list;
  //   rows with no blank row between them (a name over a title) stay together, as a sign-off;
  //   [Rules], [How it works], [Join] and [About] become links, [text](https://…) links out, and a line that is
  //   only [… WhatsApp …] becomes the button to message the Director.
  const PAGE_LINKS = [[/how it works/i, '#/rules/how-it-works'], [/rules/i, '#/rules'], [/join/i, '#/join'], [/about/i, '#/about'], [/ladder|ranking/i, '#/ladder']];
  const titleCase = t => {
    const words = t.replace(/\([^)]*\)/g, ' ').split(/[\s—–-]+/).filter(w => w.replace(/\W/g, '').length > 3);
    return words.length > 0 && words.filter(w => /^["'“‘(]?[A-Z0-9]/.test(w)).length / words.length >= 0.75;
  };
  const isHeading = t => t.length <= 90 && !/[.,;]$/.test(t) && !/\.\s/.test(t) && titleCase(t);
  const step = t => t.match(/^(\d+)\.\s+(.{2,80})$/);
  const label = t => { const m = t.match(/^([^.:?!]{2,60}?[:?])\s+(\S.*)$/); return m && titleCase(m[1]) ? m : null; };
  const inline = t => esc(t)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, text, url) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`)
    .replace(/\[([^\]]+)\]/g, (m, text) => { const hit = PAGE_LINKS.find(([re]) => re.test(text)); return hit ? `<a href="${hit[1]}">${text}</a>` : text; });
  const withLabel = t => { const m = label(t); return m ? `<b>${inline(m[1])}</b> ${inline(m[2])}` : inline(t); };

  function sheetPage(lines, s, page) {
    const blocks = [];
    let cur = [];
    for (const l of lines) { if (l) cur.push(l); else if (cur.length) { blocks.push(cur); cur = []; } }
    if (cur.length) blocks.push(cur);
    const title = blocks.length && blocks[0].length === 1 && blocks[0][0].length <= 90 ? blocks.shift()[0] : '';
    const out = [];
    let list = false, paras = 0;
    const closeList = () => { if (list) { out.push('</ul>'); list = false; } };
    const button = text => {
      const msg = page === 'join' ? `Hi ${first(s)}, I'd like to join the Cape Town Challengers Ladder.\n` : `Hi ${first(s)}, a question about the Cape Town Challengers Ladder: `;
      return `<p class="cta-row"><a class="btn" href="${wa(s, msg)}" target="_blank" rel="noopener">${esc(text)}</a></p>`;
    };
    for (const block of blocks) {
      // A name over a title: short lines together with no full stops.
      if (block.length > 1 && block.every(l => l.length <= 40 && !/[.:]$/.test(l))) {
        closeList(); out.push(`<p class="signoff">${block.map(inline).join('<br>')}</p>`); continue;
      }
      for (const t of block) {
        const btn = t.match(/^\[([^\]]*whats\s?app[^\]]*)\]$/i);
        const st = step(t);
        if (btn) { closeList(); out.push(button(btn[1])); continue; }
        if (st && !/\.$/.test(st[2])) { closeList(); out.push(`<h4 class="step"><span>${st[1]}</span> ${inline(st[2])}</h4>`); continue; }
        if (list && (label(t) || (t.length <= 100 && !/\.$/.test(t) && !isHeading(t)))) { out.push(`<li>${withLabel(t)}</li>`); continue; }
        closeList();
        if (isHeading(t.replace(/:$/, ''))) {
          const h = /:$/.test(t) ? 'h4' : 'h3'; // "Heading:" introduces a list, so it's a sub-heading
          out.push(`<${h}>${inline(t.replace(/:$/, ''))}</${h}>`);
        } else {
          const lede = paras === 0 && !out.length && t.length <= 320;
          out.push(`<p${lede ? ' class="lede"' : ''}>${withLabel(t)}</p>`);
          paras++;
          if (page === 'join' && /visitor pass/i.test(t) && !out.includes(bank)) out.push(bank);
        }
        if (/:$/.test(t)) { out.push('<ul>'); list = true; }
      }
    }
    closeList();
    return { title, body: out.join('\n') };
  }

  // The site's own parts around the Director's words: the contact card, links on, and how details are kept.
  const contactCard = s => `
      <div class="contact-card">
        <div>
          <p class="kicker">Ladder Director</p>
          <p class="who">${s.director}</p>
          <p class="muted">${phone(s)}</p>
        </div>
        <a class="btn" href="${wa(s, `Hi ${first(s)}, a question about the Cape Town Challengers Ladder: `)}" target="_blank" rel="noopener">WhatsApp ${first(s)}</a>
      </div>`;
  const fromSheet = (page, lines, s) => {
    const { title, body } = sheetPage(lines, s, page);
    const extra = {
      about: `<p class="cta-row"><a class="btn" href="#/join">Join the ladder</a> <a class="btn ghost" href="#/rules/how-it-works">How it works</a> <a class="btn ghost" href="#/rules">Full rules</a></p>`,
      how: `<p class="cta-row"><a class="btn ghost" href="#/rules">Read the full rules</a></p>${contactCard(s)}`,
      join: `<h3>Your details</h3><p class="muted">Only your display name is shown on the site, with your club and results. Your full name and contact details stay with the Ladder Director and are only used to run the ladder.</p>`,
    }[page] || '';
    return { title, body: `<article class="prose sheet-page${page === 'how' ? ' rules' : ''}">\n${body}\n${extra}\n</article>` };
  };

  const about = s => `
    <article class="prose">
      <p class="lede">Proper singles, all year round: a ladder for Cape Town's club players to find good matches, climb by beating the player above them and keep their game sharp between league seasons.</p>
      <h3>Our mission</h3>
      <p>To give every competitive singles player in Cape Town a fair, friendly and well-run way to play meaningful matches, whatever their club, with clear rules, honest scoring and a home court at Claremont Tennis Club.</p>
      <h3>How it works</h3>
      <ul>
        <li>One men's singles ladder. You can challenge anyone up to ${s.challengeRange} places above you.</li>
        <li>Beat them and you take their place; everyone in between moves down one.</li>
        <li>Matches are best of three sets, played within ${s.matchWindowDays} days of the challenge, usually at Claremont.</li>
        <li>Results from the Cape Town Singles League, TSA tournaments, club champs and club ladders count too when both players are on the ladder.</li>
        <li>Going on holiday, injured or playing a tournament? Tell the Ladder Director (a freeze). Away for a week or more, you're marked unavailable, so nobody can challenge you meanwhile; away for less, you can still be challenged, just not on the days you're away.</li>
      </ul>
      <h3>Who runs it</h3>
      <p>The ladder is run by ${s.director}, the Ladder Director, who seeds new players, approves freezes and settles disputes. It's hosted by <a href="https://claremonttennis.co.za/" target="_blank" rel="noopener">Claremont Tennis Club</a>, which also runs Sunday Singles.</p>
      <p class="cta-row"><a class="btn" href="#/join">Join the ladder</a> <a class="btn ghost" href="#/rules/how-it-works">How it works</a> <a class="btn ghost" href="#/rules">Full rules</a></p>
    </article>`;

  const howItWorks = s => `
    <article class="prose rules">
      <p class="lede">The ladder's rules on one page. This is a short version: the <a href="#/rules">full rules</a> are the official ones.</p>

      <h3 id="seeding">1. Seeding and new players</h3>
      <ul>
        <li>The Ladder Director seeds players from league pedigree, official TSA results (Opens and Masters) and club seeding.</li>
        <li>New players are added during the season and get <b>one placement match</b>: an unrestricted first challenge approved by the Director, capped at #2 or #3. Nobody enters at #1.</li>
        <li>Win it and you take that spot (everyone affected moves down one). Lose it and you stay at your entry position (or play one lower placement match), then the normal range applies.</li>
        <li><b>December 2026 is launch month:</b> players joining in December are slotted straight in by the Director, with no placement match. From <b>1 January 2027</b> the opening standings are locked and newcomers play a placement match against an opponent the Director picks.</li>
      </ul>

      <h3 id="challenges">2. Challenges and movement</h3>
      <ul>
        <li><b>Range:</b> challenge up to <b>${s.challengeRange} places above you</b> (#8 may challenge #7, #6, #5 or #4), whether or not they're available. Only when <b>none of those ${s.challengeRange}</b> is available in a week (unavailable, or already holding a challenge they received that week) can you go further, and then only as far as the nearest player above them who is, for a match that week.</li>
        <li><b>Reply first:</b> while a challenge someone sent you (or a request to move your match) is waiting for your answer, you can't make a challenge of your own. Pick one of their times, offer others, or refuse it.</li>
        <li><b>Withdrawing:</b> until you've both agreed a time, the challenger can withdraw the challenge, with no penalty.</li>
        <li><b>Refusing (declining):</b> until you've both agreed a time, you can refuse a challenge. Nobody moves on the ladder, but it costs you <b>14 days of your own challenges</b>, counted from the day you decline: no challenge you make can be played on them. Days in a week when you're already playing a challenge you made don't count, so it moves on past them. Accept a challenge after declining and it's 7 days. Each decline counts. The Ladder Director can waive it (a genuine clash, say).</li>
        <li><b>Leapfrog:</b> if the challenger wins, they take the loser's place and the loser and everyone in between move down one. If the defender wins, nothing changes.</li>
        <li><b>One a week each way:</b> each week (Monday to Sunday, by the day it's played) you can play <b>one challenge you made</b> and <b>one you received</b>. You can also book one in for the following week, made or received. A challenge counts once its time is agreed.</li>
        <li><b>Challenging on the site:</b> you can have up to <b>${s.openRequestsMax || 4} challenges</b> out at once while they're being arranged. As soon as one is booked, the site cancels the others. That doesn't count as you cancelling them.</li>
        <li><b>Rematch cooldown:</b> you can't challenge the same opponent again within <b>${s.rematchCooldownDays / 7} weeks</b> (unless the earlier challenge was dropped for a genuine schedule clash).</li>
        <li><b>Title Shot:</b> only #2 can challenge #1, and only after winning <b>3 ladder matches in a row</b> (on the way up or while at #2). A loss, or dropping below #2, resets the run. Win the Title Match and you're #1; the old #1 drops to #2 and needs 3 straight wins for a rematch. #1 picks the venue, anywhere in Cape Town.</li>
        <li><b>1-place tier:</b> a few players, told individually by the Director, play only the player directly above or below them. The Director can allow 2 places if a neighbour is frozen or can't play, and lifts the limit once they climb.</li>
      </ul>

      <h3 id="format">3. Match format and balls</h3>
      <ul>
        <li><b>Best of three full sets.</b> If you both agree before the first point, the third set can be a <b>10-point super tiebreak</b> or a <b>4-game short set</b> (first to 4 by 2 games, tiebreak at 4–4).</li>
        <li><b>Approved balls only:</b> Slazenger Wimbledon, Dunlop Fort or Wilson US Open.</li>
        <li><b>Winner keeps the extra tin:</b> both players bring a new tin. One is opened, the winner keeps the unopened one and the loser takes the used balls.</li>
        <li>If one player has no new balls, the match goes ahead with the other tin. If the player who brought balls wins, the loser pays them for a tin. If the player without balls wins, they don't get a tin.</li>
        <li>If neither has new balls, play with used balls if you both agree. If either of you won't, the match is cancelled with no reschedule and no penalty. Wrong-brand balls count as old balls.</li>
      </ul>

      <h3 id="venue">4. Venue and visitor fees</h3>
      <ul>
        <li><b>Claremont Tennis Club</b> is the home venue. Play any day, at any agreed time.</li>
        <li><b>Visitor pass, R250 for six months:</b> covers court fees for ladder matches at Claremont for non-members. Claremont members pay nothing. The pass must be paid before you play, with proof of payment sent to the Ladder Director.${bank}</li>
        <li>Another venue is fine if <i>both</i> players agree, but the visitor there pays that club's fees. Proposing another venue isn't a "reasonable option" for walkover purposes. Once agreed, though, a no-show there is a walkover.</li>
        <li><b>Floodlights</b> aren't covered by the pass. Daylight play is advised. Lights you both agree to are split 50/50, and nobody can be forced to pay for them. Turning down a night slot because of the lights isn't refusing a reasonable time, as long as you offer daylight or weekend options.</li>
      </ul>

      <h3 id="scheduling">5. Scheduling</h3>
      <ul>
        <li><b>${s.matchWindowDays}-day window:</b> play within ${s.matchWindowDays} days of the challenge. Confirm the date and time with the Ladder Director beforehand and send him the score afterwards.</li>
        <li><b>Proposals:</b> the challenger offers 2 or 3 reasonable times in the window (weekday evenings, weekends). If none work, the defender offers at least 2 more. The Director rules on any dispute about what's reasonable.</li>
        <li>Saturday mornings (up to 1pm) and Sundays are recommended. Ladder matches carry on during the Mixed and Doubles leagues and <b>pause during the Singles League</b>.</li>
        <li><b>No forfeits for busy calendars:</b> if you both act in good faith but can't find a slot, the challenge is cancelled with no penalty. Make it a priority in the next window. Meanwhile, whoever had time free may issue or accept another challenge.</li>
        <li>As little as one match a month is fine during busy periods. Nobody is removed for inactivity.</li>
        <li><b>Club ladders elsewhere:</b> if you already have a club ladder match booked when challenged, your ${s.matchWindowDays}-day window starts the day after it. You can defer like this only once every 4 weeks.</li>
      </ul>

      <h3 id="forfeits">6. Confirmed fixtures and forfeits</h3>
      <ul>
        <li>Once you've both agreed a date and time, you can <b>reschedule</b> or <b>cancel</b> on your ladder page. If you reschedule, the other player picks a new time, or keeps the old one.</li>
        <li><b>If you cancel, or don't turn up, expect to forfeit.</b> The Ladder Director rules on every forfeit, but that's the normal outcome, including for injury, illness and personal emergencies. The other player wins and takes your place if you were above them.</li>
        <li>A forfeit counts on the ladder as if the match had been played, but not in either player's win/loss stats.</li>
        <li><b>If you both agree the match can't be played</b> (rain, a closed court, something that affects everyone), either of you can ask the Ladder Director for a ruling on WhatsApp. The match stays as it is until he rules.</li>
        <li><b>Three forfeits in a row:</b> the normal drops plus a further <b>5 places</b>. Completing any match resets the count.</li>
      </ul>

      <h3 id="rain">7. Rain</h3>
      <ul>
        <li>A match stopped by rain resumes from the exact score. If you both decide not to continue, nothing changes and it's logged as an incomplete match.</li>
        <li>For a rain-stopped match or a rainout, there's no new ${s.matchWindowDays}-day window: you have <b>7 more days</b> from the rained-out date.</li>
      </ul>

      <h3 id="freezes">8. Freezes</h3>
      <p>Whatever the reason, a frozen player shows on the site as <b>Unavailable</b> only while he's away for <b>7 days or more</b> (or with no end date): he can't challenge or be challenged. Away for less than a week, he can challenge and be challenged as usual, but matches can't be booked on the days he's away. So a long freeze stops showing as Unavailable once he's back within 6 days.</p>
      <ul>
        <li><b>Event freezes</b> (no drop): official CT Singles League fixtures, TSA tournaments, and club champs at any Cape Town club. A short event doesn't make you unavailable; the event's own matches against other ladder players still count (see below). Others can still pass you by beating someone above you.</li>
        <li><b>Injury:</b> tell the Ladder Director before accepting or confirming a match. Injured players can't play while they're injured. Nothing changes for the first 2 weeks. Then you drop 2 places at 4 weeks, 2 more at 6, 8 and 10 weeks (8 in all), then 1 more every 2 weeks until you're fit.</li>
        <li><b>Holiday:</b> up to 14 days, once every 6 months, if you tell the Ladder Director in advance (before being challenged, with no open challenge). If you didn't, and you're challenged and can't play in the window, it's a forfeit.</li>
        <li><b>Festive break</b> (19 Dec 2026 to 3 Jan 2027): an optional freeze that doesn't use up your holiday allowance. Matches carry on for everyone else. December is holiday season, so be patient about availability: if you're away you can freeze or hold challenges until the new year without penalty.</li>
        <li>Only the Ladder Director can approve a freeze.</li>
      </ul>

      <h3 id="external">9. External matches count</h3>
      <ul>
        <li>A completed singles match between two ladder players in the <b>CT Singles League, a TSA tournament, club champs or an official club ladder</b> counts, however far apart they are.</li>
        <li>If the lower-ranked player wins, they leapfrog (and the 4-week cooldown applies). If the higher-ranked player wins, nothing changes. Walkovers and pre-match withdrawals don't count.</li>
        <li>The winner sends the result to the Ladder Director within 48 hours. Friendlies and practice matches never count.</li>
      </ul>

      <h3>Sportsmanship</h3>
      <p>Fair line calls, honest scheduling and prompt score reporting. Any dispute is settled by the Ladder Director.</p>
      <h3>The rules on this site are the official ones</h3>
      <p>The <a href="#/rules">full rules</a> published here replace any earlier PDF, email or message. The Ladder Director can update them at any time, and changes apply as soon as they're published.</p>
      <p class="signoff">The official rules, in short. Any question of interpretation is settled by the Ladder Director, ${s.director}.</p>

      <div class="contact-card">
        <div>
          <p class="kicker">Ladder Director</p>
          <p class="who">${s.director}</p>
          <p class="muted">${phone(s)}</p>
        </div>
        <a class="btn" href="${wa(s, `Hi ${first(s)}, a question about the Cape Town Challengers Ladder: `)}" target="_blank" rel="noopener">WhatsApp ${first(s)}</a>
      </div>
    </article>`;

  // The official rules, word for word from the Ladder Director's doc ("Rules: Challengers Ladder"). The server
  // reads the doc itself (doc: its rules, already laid out by rules.js, with <!--bank--> for the bank box);
  // without it, the built-in copy between the markers is shown, written by tools/rules-from-doc.js.
  const rules = (s, doc) => `
    <article class="prose rules full">
      <p class="lede">The official rules of the Cape Town Challengers Ladder.</p>
${doc ? doc.replace(/<!--bank-->/g, bank) : builtInRules()}
      <div class="contact-card">
        <div>
          <p class="kicker">Ladder Director</p>
          <p class="who">${s.director}</p>
          <p class="muted">${phone(s)}</p>
        </div>
        <a class="btn" href="${wa(s, `Hi ${first(s)}, a question about the Cape Town Challengers Ladder: `)}" target="_blank" rel="noopener">WhatsApp ${first(s)}</a>
      </div>
    </article>`;
  const builtInRules = () => `
      <!-- rules:begin -->
      <nav class="toc">
        <a href="#/rules/seeding">1. Seeding</a><a href="#/rules/challenges">2. Challenges</a><a href="#/rules/format">3. Format &amp; balls</a><a href="#/rules/venue">4. Venue &amp; fees</a><a href="#/rules/scheduling">5. Scheduling &amp; forfeits</a><a href="#/rules/freezes">6. Freezes &amp; injury</a><a href="#/rules/external">7. External matches</a><a href="#/rules/title-shot">Title Shot</a><a href="#/rules/one-rank">1-rank tier</a><a href="#/rules/governing">8. Governing rules</a><a href="#/rules/sportsmanship">9. Sportsmanship</a>
      </nav>

      <h3 id="seeding">1. Seeding &amp; New Entrants</h3>
      <ul>
        <li><b>Initial Seeding:</b> Player rankings are seeded by the Ladder Director based on each player’s <b>league pedigree</b> and <b>official TSA tournament records</b> (including Open tournaments and Masters events) and your club seeding/results in league.</li>
        <li><b>Mid-Season New Entrants:</b> New players joining after the ladder has launched are added to the list and granted <b>one Unrestricted First Challenge</b> (Placement Match) approved by the Ladder Director based on their known competitive level (capped at challenging <b>#2 or #3</b> maximum—nobody enters directly at #1):
        <ul>
          <li><b>Win:</b> The newcomer takes the opponent’s spot and all affected players slide back one position.</li>
          <li><b>Loss:</b> The newcomer remains at their entry position (or plays one lower placement match approved by the Director) before standard challenge range rules apply.</li>
        </ul></li>
      </ul>
      <h4>Inaugural Launch Window &amp; Direct Seeding (December 2026):</h4>
      <ul>
        <li><b>Direct Entry Without Placement Matches:</b> Because December 2026 is the inaugural launch month—with founding players joining in waves as registrations and visitor passes are finalized—new entrants accepted during December will be slotted directly into their intended ranking position by the Ladder Director without playing an initial placement match. Surrounding players will shift down one spot accordingly to accommodate the seeded entry.</li>
        <li><b>1 January 2027 Cutoff (Standard Placement Rules Take Effect):</b> On <b>1 January 2027</b>, the opening ladder standings are officially locked. Any new player joining <b>Challengers</b> on or after 1 January 2027 must complete a formal <b>placement match</b> (against an opponent designated by the Ladder Director) to determine their starting rank.</li>
        <li><b>December Festive &amp; Holiday Leniency:</b> December is a peak family holiday period, and all participants are expected to exercise patience and mutual understanding around availability. Players traveling or away with family during December may activate a penalty-free festive freeze or delay challenges until they return in the new year without losing their ranking or incurring scheduling penalties.</li>
      </ul>

      <h3 id="challenges">2. Challenge Rules &amp; Movement</h3>
      <ul>
        <li><b>Challenge Range:</b> Challengers may challenge <b>up to 4 spots above</b> their current rank (e.g., #8 may challenge #7, #6, #5, or #4). Challengers can effectively challenge higher than 4 spots if a player around their rankings is on a participation freeze. The rankings list will indicate which players are temporarily on freeze.</li>
        <li><b>Ladder Movement ("Leapfrog" Shift):</b>
        <ul>
          <li><b>Challenger Wins:</b> The winner takes the loser’s rank, and the loser—along with every player in between—slides back one position (e.g., #8 beats #5 → #8 moves to #5, #5 moves to #6, #6 moves to #7, and #7 moves to #8).</li>
          <li><b>Defender Wins:</b> Rankings remain unchanged.</li>
        </ul></li>
        <li><b>Challenge Frequency:</b> A player may issue <b>no more than one challenge per week</b> and may hold only <b>one active pending challenge</b> at a time. If the player you wish to challenge already has a match scheduled, you must wait until that match is completed before issuing a challenge to them.</li>
        <li><b>4-Week Rematch Cooldown:</b> You cannot challenge the same opponent again within a <b>4-week period</b> (unless a previous challenge was voided due to a valid mutual schedule clash).</li>
      </ul>

      <h3 id="format">3. Match Format &amp; Approved Balls</h3>
      <ul>
        <li><b>Deciding 3rd Set Options:</b> By default, matches are best of three full 6-game sets. However, <b>if both players mutually agree before the first point is served</b>, the 3rd set may be played as either a <b>10-point super tiebreak</b> OR a <b>4-game short set</b> (standard advantage scoring, first to 4 games by a 2-game margin, with a standard 7-point tiebreak played at 4–4).</li>
        <li><b>Approved Balls Only:</b> Matches may only be played with <b>Slazenger Wimbledon</b>, <b>Dunlop Fort</b>, or <b>Wilson US Open</b> balls.</li>
        <li><b>Winner Keeps the Extra Tin:</b> Both players must bring <b>one new, pressurized tin</b> of approved balls to the match. One tin is opened for play, and <b>the winner keeps the unopened tin</b> as a match prize, while the loser takes the used balls.</li>
      </ul>
      <h4>Failure to Bring Approved Balls:</h4>
      <ul>
        <li><b>One Player Arrives Without New Balls:</b> This is <b>not</b> an automatic forfeit. The match goes ahead using the single new tin brought by the other player:
        <ul>
          <li>If the player <b>who brought the balls wins</b>, the loser must reimburse/pay the winner for one new tin of approved balls.</li>
          <li>If the player <b>without balls wins</b>, they forfeit the usual "unopened tin" winner's prize (as the single new tin had to be opened to play the match).</li>
        </ul></li>
        <li><b>Both Players Arrive Without New Balls:</b> If neither player brings a new tin, both players may mutually agree to play the official match using old/used balls on hand, and the result will stand as normal. However, if <b>either player is not happy</b> playing with used balls, the match is <b>cancelled immediately with no rescheduling</b>. Because both players were at fault for failing to bring balls and wasted their own time, no further ranking penalty or forfeit applies.</li>
        <li>Bringing the wrong brand of ball will be treated the same in the above rules as bringing old balls, meaning both players can come to an arrangement in a similar way as discussed above.</li>
      </ul>

      <h3 id="venue">4. Venue &amp; Visitor Fees</h3>
      <ul>
        <li><b>Official Host Venue:</b> <b>Claremont Tennis Club</b> is the official host venue for the Cape Town Challengers Ladder. Matches are not restricted to a specific day or social session—players may arrange to play on <b>any day and at any agreed time</b>.</li>
        <li><b>Visitor Pass (R250):</b>
        <ul>
          <li><b>Non-Members of Claremont TC:</b> Pay a one-off, specially reduced <b>R250 bi-annual fee</b>, which covers <b>all visitor fees</b> for ladder matches at Claremont TC <b>for six months</b>.</li>
          <li><b>Claremont TC Members:</b> No visitor fee applies.</li>
        </ul></li>
        <li><b>Alternative Venues:</b> Players are permitted to play a ladder match at an alternative club/venue <b>only if both players mutually agree</b>. However, the R250 Claremont pass does not apply at outside venues—the visiting player at that alternative venue is responsible for covering any visitor or court fees charged there (which is why playing at Claremont TC is recommended). Proposed matches at alternate venues are not counted as ‘’reasonable’’/legit schedule options, so a walkover cannot be effective if the defender doesn’t want to travel to your alternate club. However, once your opponent agrees on the alternate venue, after that a walkover will count if your opponent doesn’t pitch up.</li>
        <li>The visitor’s pass must be paid fully for a participant to be able to play matches. The fee should be sent to the following banking details with proof of payment sent to Fin:${bank}</li>
      </ul>
      <h4>Floodlight Costs (Daylight Play Advised):</h4>
      <ul>
        <li><b>Not Included in Fees:</b> Floodlight fees are <b>not</b> covered by in the R250 visitor pass.</li>
        <li><b>Daylight Scheduling:</b> Players are strongly advised to schedule matches during daylight hours (including weekday early evenings from latest 5:30 PM during summer daylight). When your opponent doesn’t work you can choose an earlier start time.</li>
        <li><b>Splitting Light Costs:</b> If both players mutually agree to book a night match—or agree to switch on the floodlights if a late-afternoon match runs into dusk—<b>the cost of the lights is split 50/50</b> between both players.</li>
        <li><b>No Forced Night Fees:</b> Neither player can be forced to pay for floodlights. If a player can only play after dark and insists on a night slot, they must either cover the full floodlight fee themselves or propose daylight/weekend slots instead.</li>
        <li><b>Floodlight Exemption:</b> Declining a late-evening slot solely to avoid floodlight charges does not count as refusing a reasonable time, provided the player offers valid daylight or weekend alternatives.</li>
      </ul>

      <h3 id="scheduling">5. Scheduling, Rollovers, Forfeits &amp; Club Ladder Overlap</h3>
      <ul>
        <li><b>10-Day Match Window:</b> Once a challenge is issued, the match should be played within <b>10 days</b>. Both players must confirm the agreed date and time with the Ladder Director, Fin Manjoo beforehand and report the score afterward to him.</li>
        <li><b>Scheduling Proposals, Recommended Times &amp; Disputes:</b>
        <ul>
          <li><b>Initial Proposal:</b> When issuing a challenge, the challenger must propose <b>2 or 3 reasonable date and time options</b> within the 10-day window (such as weekday evenings outside standard working hours or weekend slots at any time).</li>
          <li><b>Counter-Options:</b> If the defender cannot make those options, they must propose <b>at least 2 reasonable counter-options</b> within the same 10-day window.</li>
          <li><b>Director Ruling:</b> If there is any dispute over whether proposed dates and times were reasonable and legitimate (or if a player refuses to engage in good faith), the Ladder Director will make the final determination.</li>
          <li><b>Recommended Match Days &amp; League Overlap:</b> Players are recommended to use <b>Sundays any time or Saturdays any time—particularly Saturday mornings up to 1pm</b>—to book courts for these ladder matches, though fixtures can be arranged on any day. Ladder fixtures continue during <b>Mixed and Doubles leagues</b>, and pause during <b>Singles League</b>.</li>
        </ul></li>
        <li><b>Schedule Mismatches &amp; Penalty-Free Rollovers:</b>
        <ul>
          <li><b>No Forfeits for Unavailable Calendars:</b> Players will never be handed a forfeit simply because they cannot make a proposed time. If two players act in good faith but cannot find a mutually workable slot within the 10-day window, the challenge is <b>cancelled without penalty</b>.</li>
          <li><b>Next-Window Priority &amp; Interim Challenges:</b> Both players must prioritize scheduling their match in the <b>next window</b> as an alternative. While waiting for that next window, the player who had open availability is free to issue or accept a separate challenge in the meantime—allowing an active player to play two matches across a two-week stretch while a busier player completes one match over a two-to-three-week window.</li>
        </ul></li>
        <li><b>Flexible Pacing, Busy-Schedule Allowance &amp; No Removal for Inactivity:</b>
        <ul>
          <li><b>Busy-Schedule Allowance:</b> Players are permitted to play as little as <b>one match per month</b> during busy work or family periods but are advised to find time to play a second match in the month. There is no penalty for playing less often—active players who compete more regularly simply gain more opportunities to challenge upward and climb the rankings.</li>
          <li><b>No Removal for Inactivity:</b> Players are never deleted from the ladder for inactivity—rankings only drop through confirmed-fixture forfeits/walkovers or extended injury decay.</li>
        </ul></li>
        <li><b>Confirmed-Fixture Forfeits &amp; The 3-Consecutive-Forfeit Penalty:</b>
        <ul>
          <li><b>When Forfeits Apply (Confirmed Fixtures Only):</b> A forfeit loss applies <b>only</b> once both players have <b>mutually confirmed a specific match date and time</b>, and one player subsequently cancels, attempts to move the fixture, cancels late (within 24 hours of match time), or fails to arrive (excluding rainouts or genuine emergencies). In that case, the non-offending player wins by forfeit and takes the defaulting player's ranking spot (applied equally to Claremont members and non-members).</li>
          <li><b>3-in-a-Row Penalty:</b> Any player who forfeits <b>3 matches in a row</b> suffers the normal rank drops plus an additional <b>5-spot penalty drop</b> on the ladder. Completing any single match resets the consecutive forfeit counter to zero.</li>
        </ul></li>
        <li><b>Interaction with Internal Club Ladders from Other Clubs:</b>
        <ul>
          <li><b>Registration Requirement:</b> Internal club ladder results only update the Cape Town Ladder when <b>both players are registered participants</b> on the Cape Town Ladder at the time of the match.</li>
          <li><b>No Double-Booking Penalty:</b> If a player already has a confirmed match scheduled on their home club ladder when they receive a Cape Town Ladder challenge, they are not required to play both in the same week—their <b>10-day Cape Town match window begins the day after</b> their scheduled club ladder match is played.</li>
          <li><b>Deferral Cap:</b> A player may only defer a Cape Town challenge behind an internal club ladder match <b>once every 4 weeks</b>, ensuring all participants remain actively challengeable on the Cape Town Ladder.</li>
        </ul></li>
      </ul>
      <h4>Sporting Scheduling &amp; Confirmed-Fixture Forfeits:</h4>
      <ul>
        <li><b>Avoiding Technical Forfeits:</b> The ladder is built to minimize forfeits. If two players offer legitimate, reasonable times in good faith but genuinely cannot find a schedule slot that works for both, players should not push for a technical forfeit—instead, mutually drop the challenge and move on to challenge another opponent who fits your schedule within your allowed bracket.</li>
        <li><b>Confirmed Fixtures Are Binding:</b> Forfeits apply once a player has <b>confirmed and agreed</b> to a specific match date and time. Only after that, if a player subsequently attempts to change the confirmed fixture, backs out, or gives excuses for why they cannot make it (outside of rain or an approved emergency), <b>it counts as an official forfeit loss</b>, and the opponent takes their ranking spot.</li>
      </ul>
      <h4>Rain-Affected Matches (7-Day Reschedule Limit):</h4>
      <ul>
        <li><b>Match Stopped by Rain:</b> If rain halts a match already in progress, play must resume from the <b>exact set, game, and point score</b> where it was stopped. Both players must arrange the continuation using the standard scheduling process (proposing 2–3 reasonable date/time options).</li>
        <li><b>Option Not to Continue:</b> If a match is stopped by rain and both players mutually decide <b>not</b> to schedule a continuation, <b>no ranking changes take place</b>, and the partial score is logged in the match history as an <b>Incomplete Match</b>.</li>
        <li><b>Match Rained Out Before Starting:</b> If rain prevents a match from starting at all, players must reschedule using the same standard proposal process.</li>
        <li><b>7-Day Maximum Window:</b> For both rain-stopped matches and pre-match rainouts, players do <b>not</b> receive a new 10-day window—they have a maximum of <b>7 additional days</b> from the rained-out date to reschedule and complete the match.</li>
      </ul>

      <h3 id="freezes">6. Official Event Freezes &amp; Progressive Injury Decay</h3>
      <ul>
        <li><b>Approved Event Freezes (No Ranking Drop):</b> Players may request a temporary ladder fixture freeze—which means they won’t forfeit matches despite not playing, but one can still move ahead of you if they beat someone ranked above you:
        <ul>
          <li><b>Official Cape Town Tennis Singles League</b> fixtures,</li>
          <li><b>Official TSA Tournaments</b> (such as Open tournaments and Masters events), and</li>
          <li><b>Club Championships</b> (at any other club in Cape Town).</li>
          <li>There is one exception to this rule: An event freeze pauses incoming ladder challenges only; head-to-head results played against other ladder members during these official events will count in the rankings <b>(see Section 7)</b>.</li>
        </ul></li>
        <li><b>Injury Grace Period &amp; Progressive Ranking Drops:</b>
        <ul>
          <li>A player carrying an injury must notify the Ladder Director <b>before</b> accepting or confirming a match. Injured players cannot be challenged or play matches while frozen.</li>
          <li>An injured player holds their fixtures for a <b>2-week grace period</b>. If they remain unable to play beyond 2 weeks, their ranking drops progressively every two weeks as follows:
          <ul>
            <li><b>At 2 weeks:</b> Drop <b>0 spots</b></li>
            <li><b>At 4 weeks:</b> Drop <b>2 spots</b> (2 spots total)</li>
            <li><b>At 6 weeks:</b> Drop <b>2 more spots</b> (4 spots total)</li>
            <li><b>At 8 weeks:</b> Drop <b>2 more spots</b> (6 spots total)</li>
            <li><b>At 10 weeks:</b> Drop <b>2 more spots</b> (8 spots total), continuing by an additional 1 spot every subsequent 2-week period until fit to return.</li>
          </ul></li>
        </ul></li>
        <li><b>Post-Confirmation Injury / Withdrawal = Defeat:</b> Once a player confirms they are fit and agrees to a scheduled match date and time, <b>any subsequent withdrawal due to injury or illness before the match is played counts as an official defeat (forfeit loss)</b>, and the opponent takes their ranking spot.</li>
      </ul>
      <h4>Holiday Freezes &amp; Festive Season Exemption:</h4>
      <ul>
        <li><b>Personal / Family Holiday Allowance:</b> Players may freeze their ladder participation for <b>up to 2 weeks (14 days total) once every 6 months</b> without affecting their ranking, provided they notify the Ladder Director <b>in advance</b> (before receiving a challenge and with no active challenge currently pending).</li>
        <li><b>Late Notice = Forfeit:</b> If a player fails to notify the Ladder Director of their holiday dates beforehand and receives a challenge they cannot fulfill within the 10-day window, <b>it counts as a forfeit loss</b>.</li>
        <li><b>Christmas Season Exemption (19 December 2026 – 3 January 2027):</b> Players may optionally choose to freeze their ladder participation during the two-week Christmas/New Year period (<b>19 December 2026 to 3 January 2027</b>) without affecting their ranking. This festive freeze <b>does not count</b> toward a player's 2-week allowance per 6 months—meaning players who freeze over Christmas still retain their full 2-week holiday allowance for the rest of the 6-month period. (Other players may still issue and accept challenges as normal.)</li>
      </ul>

      <h3 id="external">7. Official External Matches Count (League, TSA &amp; Club Champs)</h3>
      <ul>
        <li>Any completed head-to-head singles match between two ladder participants in <b>Official Cape Town Singles League</b>, <b>Official TSA Tournaments</b>, <b>Club Championships,</b> or your official <b>internal club ladder</b> automatically counts toward the ladder rankings—<b>regardless of how many spots apart the two players are ranked</b> on the Cape Town ranking (the 4-spot challenge limit does not apply).</li>
        <li>If the lower-ranked player wins, they move ahead of the higher-ranked opponent using the standard leapfrog shift (and the 4-week rematch cooldown applies). If the higher-ranked player wins, rankings remain unchanged.</li>
        <li><b>Completed Matches Only:</b> Pre-match walkovers or withdrawals in external tournaments do not trigger rank changes; the match must begin on court to count.</li>
        <li><b>Reporting:</b> The winner must submit the official result to the Ladder Director within <b>48 hours</b>. Friendly or practice matches outside the ladder never count.</li>
      </ul>

      <h3 id="title-shot">The Title Shot (Challenging for #1)</h3>
      <ul>
        <li><b>Exclusive #2 Contender Rule:</b> The #1 ranked player is exempt from standard 4-spot challenges and may <b>only</b> be challenged by the <b>#2 ranked player</b> in an official <b>Title Match</b> (with the exception of the external match rule in section 7).</li>
        <li><b>3-Win Qualification Streak:</b> To earn a Title Shot, the #2 player must win <b>3 consecutive ladder matches in a row</b> (counted either on their climb to #2 or while holding #2). If the #2 player loses a match or drops below #2 before the Title Match is played, the streak resets.</li>
        <li><b>Title Match Outcome:</b> If the #2 contender wins the Title Match, they claim the #1 spot and the former #1 drops to #2 (and must win 3 consecutive matches to earn a rematch). If #1 wins, the challenger remains at #2 and their streak resets to zero.</li>
        <li>The No.1 seed has the exclusive right to select the <b>venue of the title match</b> as long as it is in Cape Town.</li>
      </ul>

      <h3 id="one-rank">1-Rank Challenge Restriction For Certain Players</h3>
      <ul>
        <li><b>1-Spot Challenge Limit:</b> To ensure competitive, well-matched fixtures for specific players at the bottom of the table (where communicated to the player by the Ladder Director on an individual basis), only the selected players designated in this tier are restricted exclusively to matches against opponents within a <b>1-rank difference</b> (1 spot directly above or 1 spot directly below their current ranking).</li>
        <li><b>Progression &amp; Freeze Exceptions:</b> If a designated player's immediate 1-rank neighbor is on an approved freeze or unable to schedule within the window, the Ladder Director may authorize a 2-spot matchup to prevent the bottom of the table from stalling. If a designated player wins consistently and climbs into the main competitive tier, the Ladder Director may lift the 1-rank restriction.</li>
      </ul>

      <h3 id="governing">8. Governing Rules and Amendments</h3>
      <h4>8.1 Precedence of Official Website Rules</h4>
      <p>The version of these Rules and Regulations currently published on the official <b>Challengers</b> website shall constitute the sole binding and governing rules of the competition. Upon publication, the online rules expressly supersede and replace all prior versions, preliminary drafts, PDF documents, emails, WhatsApp messages, or verbal communications circulated previously.</p>
      <h4>8.2 Amendments and Operational Clarifications</h4>
      <p>The Ladder Director reserves the right to amend, update, supplement, or clarify these rules at any time as reasonably required to preserve competitive integrity, address unforeseen circumstances, or resolve practical issues experienced during the course of play (including, without limitation, rain-affected fixtures, court availability, and scheduling contingencies). All amendments and clarifications take immediate effect upon publication on the official website, and continued participation in the ladder constitutes acceptance of the governing rules as updated.</p>
      <h4>8.3 Ambiguity and Disputes</h4>
      <p>The Ladder Director holds sole and final authority regarding the interpretation, administration, and enforcement of these rules. In the event of any ambiguity, dispute, or matter not expressly provided for herein, the determination of the Ladder Director shall be final and binding upon all participants.</p>

      <h3 id="sportsmanship">9. Sportsmanship</h3>
      <ul>
        <li>All participants are expected to uphold strict fair play on line calls, honest scheduling, and prompt score reporting. Any rule interpretations or disputes will be settled by the Ladder Director.</li>
      </ul>
      <!-- rules:end -->`;

  const join = s => `
    <article class="prose">
      <p class="lede">We're looking for competitive singles players who want regular, meaningful matches.</p>
      <h3>Who we're looking for</h3>
      <ul>
        <li>Men who play singles at <b>league or tournament level</b>, or are working towards it (roughly MATCHi level 6 and up).</li>
        <li>From any club in Cape Town: you don't have to be a Claremont member.</li>
        <li>Players who'll answer challenges promptly, turn up and score fairly.</li>
      </ul>
      <h3>What it costs</h3>
      <ul>
        <li><b>Claremont members:</b> free.</li>
        <li><b>Everyone else:</b> a R250 visitor pass covers ladder court fees at Claremont for six months. Pay it before your first match and send the Ladder Director the proof of payment.${bank}</li>
        <li>Each match: one new tin of approved balls (the winner keeps the spare).</li>
      </ul>
      <h3>How to join</h3>
      <p>Send ${first(s)} a WhatsApp with your name, club, and your recent league or tournament results. He'll place you on the ladder and set up your placement match.</p>
      <p class="cta-row"><a class="btn" href="${wa(s, `Hi ${first(s)}, I'd like to join the Cape Town Challengers Ladder.\nName: \nClub: \nLeague / tournament level: `)}" target="_blank" rel="noopener">WhatsApp ${first(s)} to join</a></p>
      <h3>Your details</h3>
      <p class="muted">Only your first name and surname initial are shown on the site, with your club and results. Your full name and contact details stay with the Ladder Director and are only used to run the ladder.</p>
    </article>`;

  const credits = s => `
    <article class="prose">
      <dl class="credits">
        <dt>Ladder Director</dt><dd>${s.director}</dd>
        <dt>Home venue</dt><dd><a href="https://claremonttennis.co.za/" target="_blank" rel="noopener">Claremont Tennis Club</a>, 20 Annette Way, Claremont</dd>
        <dt>Content development and strategy</dt><dd>Fin Manjoo</dd>
        <dt>Programming and web design</dt><dd>David Alexander</dd>
      </dl>
      <p class="muted">Thanks to everyone who plays, reports their scores on time and keeps it friendly.</p>
    </article>`;

  // ---------- the Guide: everything in short, each part one tap from its full version ----------
  // The short versions are the site's own summaries of the Director's pages, not his words: the full pages are.
  const range = s => s.challengeRange || 4;

  // Activating a profile: what it is, three steps, and what it's for. On the Guide and on #/my. o.action is the
  // button for whoever is looking (from app.js: Activate your profile, Your ladder page, or pick yourself first);
  // o.online says whether online challenges are on for everyone yet. o.fold (the Guide): folded away behind its
  // heading unless o.open, so the Guide's cards stay near the top on a phone.
  const activate = (s, o = {}) => {
    const fin = esc(first(s));
    const head = `<h3 class="g-h">Activate your profile</h3>
      <p class="g-act-lead">Your own ladder page, on your phone.</p>`;
    const body = `<div class="g-act-grid">
        <div>
          <ol class="g-steps">
            <li><span><b>Tap “Activate your profile”.</b> WhatsApp opens with a message to the Ladder Director, ${fin}.</span></li>
            <li><span><b>He sends you your personal link.</b></span></li>
            <li><span><b>Open it once on your phone.</b> That's it: the button on the ladder becomes “Your ladder page”.</span></li>
          </ol>
          <p class="g-act-video"><a href="#/guide/videos/activate">▶ Watch how it's done (1 min)</a></p>
          ${o.action ? `<div class="g-act-do">${o.action}</div>` : ''}
        </div>
        <div class="g-act-why">
          <p class="g-act-k">What you can do with it</p>
          <ul class="g-ticks">
            <li>Enter and confirm your match results</li>
            <li>${o.online ? 'Challenge players and agree times, straight from the ladder: tap the tennis ball' : 'Challenge players and agree times online <span class="g-soon">coming soon</span>'}</li>
            <li>Add a photo and fill in your profile</li>
          </ul>
        </div>
      </div>
      <p class="g-act-note">Keep the link to yourself: anyone with it can act as you. On another phone or a PC? Open the link there too.</p>`;
    if (!o.fold) return `<section class="g-act" id="g-activate">${head}${body}</section>`;
    return `<details class="g-act g-fold" id="g-activate"${o.open ? ' open' : ''}>
      <summary><span class="g-fold-t">${head}</span>${FOLD_BTN}</summary>${body}</details>`;
  };
  const FOLD_BTN = '<span class="g-fold-btn" aria-hidden="true"></span>'; // reads Show or Hide (styles.css)

  // o.activated: this device has the player's link, so the Activate part has nothing left to tell them and goes.
  const guide = (s, o = {}) => `
    ${o.activated ? '' : activate(s, { ...o, fold: true })}
    <div class="g-cards">
      <a class="g-card" href="#/rules/how-it-works">
        <span class="g-icon" aria-hidden="true">${ICONS.climb}</span>
        <span class="g-title">How it works</span>
        <span class="g-desc">Challenge up to ${range(s)} places above, take his place, defend yours. Every step from challenge to result, in pictures.</span>
        <span class="g-go">The ladder basics</span>
      </a>
      <a class="g-card" href="#/rules">
        <span class="g-icon" aria-hidden="true">${ICONS.book}</span>
        <span class="g-title">Rules</span>
        <span class="g-desc">Challenges, the 10-day window, rain, freezes, forfeits and which outside matches count. Official Rules.</span>
        <span class="g-go">Official rules</span>
      </a>
      <a class="g-card" href="#/about">
        <span class="g-icon" aria-hidden="true">${ICONS.heart}</span>
        <span class="g-title">Mission</span>
        <span class="g-desc">Why a year-round singles ladder: more real matches between league seasons, across every club, for players at every level.</span>
        <span class="g-go">Read about the mission</span>
      </a>
      <a class="g-card" href="#/rankings">
        <span class="g-icon" aria-hidden="true">${ICONS.podium}</span>
        <span class="g-title">Behind the rankings</span>
        <span class="g-desc">Why the starting order is only a starting point, and how a few wins put you where you think you belong.</span>
        <span class="g-go">Read why</span>
      </a>
      <a class="g-card" href="#/join/more">
        <span class="g-icon" aria-hidden="true">${ICONS.racket}</span>
        <span class="g-title">Who can join</span>
        <span class="g-desc">Premier League to Division 3 singles players, and strong Division 4 and 5 players. R250 for six months if you're not a Claremont member.</span>
        <span class="g-go">Tell me more</span>
      </a>
      <a class="g-card" href="#/guide/videos">
        <span class="g-icon" aria-hidden="true">${ICONS.play}</span>
        <span class="g-title">How-to videos</span>
        <span class="g-desc">Short walkthroughs on a phone: activating your page, making a challenge and agreeing a time, then entering a result.</span>
        <span class="g-go">Watch</span>
      </a>
    </div>
    <p class="g-fb">Something not working, or an idea for the site? <a href="#/feedback">Send feedback</a></p>`;

  const ICONS = {
    play: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.2 9.2v5.6l4.6-2.8z" fill="currentColor"/></svg>',
    climb: '<svg viewBox="0 0 24 24"><path d="M7 3v18M17 3v18M7 7h10M7 12h10M7 17h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 14.5V9.5m-2.2 2.2L12 9.5l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M5 4.5h9.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h9.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 8.5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    podium: '<svg viewBox="0 0 24 24"><path d="M3 20.5h18M4.5 20.5v-6h5v6M9.5 20.5V9.5h5v11M14.5 20.5v-8h5v8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 3.5l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" fill="currentColor"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    racket: '<svg viewBox="0 0 24 24"><ellipse cx="10" cy="9" rx="5.5" ry="6.5" transform="rotate(-35 10 9)" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13.6 13.6L20 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="18.5" cy="5.5" r="2" fill="currentColor"/></svg>',
    msg: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="10" r="2.2" fill="currentColor"/></svg>',
    cal: '<svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><rect x="6.5" y="3" width="11" height="18" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.5 18h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 12.3l2.8 2.8L16 9.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ball: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.2 7.2c3 1.6 4.6 3.6 4.6 4.8s-1.6 3.2-4.6 4.8M18.8 7.2c-3 1.6-4.6 3.6-4.6 4.8s1.6 3.2 4.6 4.8" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    no: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6 18 18 6" stroke="currentColor" stroke-width="1.8"/></svg>',
    rain: '<svg viewBox="0 0 24 24"><path d="M7 15.5h10a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7 8.6a3.5 3.5 0 0 0 0 6.9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 18.5l-1 2M13 18.5l-1 2M17 18.5l-1 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    away: '<svg viewBox="0 0 24 24"><path d="M3 14.5l18-6.5-3.5 7.5-6-1-3 4-1-4.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    crown: '<svg viewBox="0 0 24 24"><path d="M4 17.5h16l1-10-5 4-4-6-4 6-5-4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4.5 20.5h15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    score: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 5v14M7 10v4M16 10h1.5v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };

  // How it works, drawn: the climb (animated in app.js), the match, making a challenge, being challenged, who books the
  // court, reporting the result, and the rest in short.
  const person = (cls, label) => `<span class="bk-p ${cls}" aria-hidden="true"></span>`;
  const howPictures = s => {
    const r = Math.min(range(s), 4), fin = esc(first(s)), home = esc(s.homeClub || 'Claremont');
    const names = ['Sam', 'Lee', 'Max', 'Ben', 'You', 'Tom']; // #5 to #10
    return `
    <section class="hw">
      <h3 class="g-h">Climbing the ladder</h3>
      <div class="climb" id="climb" data-range="${r}">
        <div class="climb-board">
          <ol class="climb-ranks" aria-hidden="true">${names.map((_, i) => `<li>#${i + 5}</li>`).join('')}</ol>
          <div class="climb-names" aria-hidden="true">${names.map((n, i) => `<span class="cl-n${n === 'You' ? ' cl-you' : ''}" data-at="${i}">${n}</span>`).join('')}</div>
          <span class="climb-bracket" aria-hidden="true"><span>in range</span></span>
        </div>
        <div class="climb-side">
          <ol class="climb-caps">
            <li>You're #9. You can challenge anyone up to ${r} places above you: #${9 - r} to #8.</li>
            <li>You challenge Lee at #6, and you play the match.</li>
            <li>You win: you take #6. Lee, Max and Ben each drop one place. Tom stays at #10.</li>
            <li>If Lee wins, nothing moves: he's defended his place. Defending is how you stay up.</li>
          </ol>
          <div class="climb-dots" role="group" aria-label="Steps">${[1, 2, 3, 4].map(n => `<button type="button" data-go="${n - 1}" aria-label="Step ${n}">${n}</button>`).join('')}</div>
        </div>
      </div>
    </section>

    <section class="hw">
      <h3 class="g-h">The match</h3>
      <div class="fmt">
        <div class="fmt-board" aria-label="An example score: 6–4, 3–6, and a 10–7 tiebreak for the 3rd set">
          <div class="fmt-row fmt-head"><span></span><span>Set 1</span><span>Set 2</span><span>3rd set</span></div>
          <div class="fmt-row w"><span>You</span><b>6</b><span>3</span><b>10</b></div>
          <div class="fmt-row"><span>Lee</span><span>4</span><b>6</b><span>7</span></div>
        </div>
        <ul class="fmt-notes">
          <li><b>Best of three sets,</b> normal scoring.</li>
          <li><b>6–6 in a set?</b> A tiebreak to 7.</li>
          <li><b>The 3rd set</b> is a full set, unless you both agree before you start to play a <b>4-game short set</b> or a <b>10-point tiebreak</b>.</li>
          <li><b>Balls:</b> you each bring a new tin of Slazenger Wimbledon, Dunlop Fort or Wilson US Open. One is opened; the winner keeps the other.</li>
        </ul>
      </div>
    </section>

    <section class="hw">
      <h3 class="g-h">Making a challenge</h3>
      <ol class="tl">
        <li><span class="tl-i">${ICONS.phone}</span><b>Open your ladder page</b><span>Your personal link opens it. No link yet? <a href="#/guide/activate">Ask the Ladder Director</a>.</span></li>
        <li><span class="tl-i">${ICONS.ball}</span><b>Tap the ball by a name</b><span>On the ladder, anyone up to ${range(s)} places above you.</span></li>
        <li><span class="tl-i">${ICONS.cal}</span><b>Offer up to three times</b><span>Within ${s.matchWindowDays || 10} days, with a venue and the 3rd-set format. Send it, then tap WhatsApp to tell him.</span></li>
        <li><span class="tl-i">${ICONS.check}</span><b>He picks one</b><span>The match is booked and goes on Fixtures.</span></li>
      </ol>
      <ul class="hw-facts">
        <li>Up to ${s.openRequestsMax || 4} challenges out at once. Once one is booked, the others are cancelled.</li>
        <li>Each week, one challenge you made and one you received.</li>
      </ul>
    </section>

    <section class="hw">
      <h3 class="g-h">When you're challenged</h3>
      <ol class="tl tl3">
        <li><span class="tl-i">${ICONS.msg}</span><b>Answer it first</b><span>You can't send a challenge of your own until you do.</span></li>
        <li><span class="tl-i">${ICONS.cal}</span><b>Pick a time</b><span>Or, if none suit, offer up to three of your own.</span></li>
        <li><span class="tl-i">${ICONS.no}</span><b>Or decline</b><span>Nobody moves, but you can't play a challenge you make for 14 days.</span></li>
      </ol>
    </section>

    <section class="hw">
      <h3 class="g-h">Who books the court at ${home}</h3>
      <div class="bk">
        <div class="bk-c"><span class="bk-ps">${person('v')}${person('v')}</span><b>Two visitors</b><span>The Ladder Director books the court, and your match is confirmed once he has. He tells you which court: put it in on your ladder page.</span></div>
        <div class="bk-c"><span class="bk-ps">${person('m')}${person('v')}</span><b>A member and a visitor</b><span>The member books the court and puts its number in on his ladder page.</span></div>
        <div class="bk-c"><span class="bk-ps">${person('m')}${person('m')}</span><b>Two members</b><span>One of you books the court and puts its number in on your ladder page.</span></div>
      </div>
      <p class="bk-key"><span class="bk-p m"></span> member <span class="bk-p v"></span> visitor</p>
      <p class="hw-note">Playing away from ${home}? You settle that club's fees. Wherever you play, the court number goes in on your ladder page once it's booked.</p>
    </section>

    <section class="hw">
      <h3 class="g-h">Reporting the result</h3>
      <ol class="tl">
        <li><span class="tl-i">${ICONS.score}</span><b>Enter the score</b><span>Either player can do it. Open the match on your ladder page, fill in the games set by set and tap <strong>Send the result</strong>.</span></li>
        <li><span class="tl-i">${ICONS.msg}</span><b>Let him know</b><span>Still at the venue? Ask him to confirm it there. Already left? Tap the WhatsApp button to send him the result to confirm.</span></li>
        <li><span class="tl-i">${ICONS.check}</span><b>He confirms it</b><span>The result is on his ladder page. He taps <strong>Yes</strong> to confirm, or <strong>No</strong> if there is an error.</span></li>
        <li><span class="tl-i">${ICONS.climb}</span><b>The ladder moves</b><span>The result goes on Results. If the challenger won, he takes the place. If not, nothing changes.</span></li>
      </ol>
      <p class="hw-note"><a href="#/guide/videos/result">▶ Watch how to enter a result (1 min)</a></p>
    </section>

    <section class="hw">
      <h3 class="g-h">Good to know</h3>
      <ul class="hw-grid">
        <li><span class="tl-i">${ICONS.cal}</span><b>Can't make it?</b><span>Reschedule on your ladder page and he picks a new time. If you cancel, expect to forfeit.</span></li>
        <li><span class="tl-i">${ICONS.rain}</span><b>Rained out</b><span>Carry on from the exact score within 7 days.</span></li>
        <li><span class="tl-i">${ICONS.away}</span><b>Away or injured</b><span>Tell the Ladder Director. Away a week or more and nobody can challenge you.</span></li>
        <li><span class="tl-i">${ICONS.racket}</span><b>Outside matches count</b><span>League, TSA, club champs and club ladders. Beat someone above you and you take his place. Add it on your ladder page.</span></li>
        <li><span class="tl-i">${ICONS.crown}</span><b>The Title Match</b><span>Only #2 can challenge #1, after winning 3 ladder matches in a row.</span></li>
        <li><span class="tl-i">${ICONS.pin}</span><b>Playing at ${home}</b><span>Not a member? The visitor pass is R250 for six months.</span></li>
      </ul>
    </section>

    <p class="g-more"><a class="btn ghost" href="#/rules/how-it-works/full">How it works in full</a> <a class="btn ghost" href="#/rules">Rules in full</a></p>`;
  };

  // The Rules page opens with the numbers people ask about most; the rules themselves follow, section by section.
  const rulesGlance = s => `
    <div class="glance">
      <div><b>${range(s)} places</b><span>the furthest up you can challenge</span></div>
      <div><b>${s.matchWindowDays || 10} days</b><span>to play a challenge once it's made</span></div>
      <div><b>1 + 1 a week</b><span>one challenge you make, one you receive</span></div>
      <div><b>7 days</b><span>to replay a match that's rained out</span></div>
      <div><b>New tin</b><span>each player brings one; the winner keeps the spare</span></div>
    </div>`;

  return { about, rules, howItWorks, join, credits, fromSheet, wa, phone, first, guide, activate, howPictures, rulesGlance };
})();
