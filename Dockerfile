FROM node:24-alpine
WORKDIR /app
# Python and Pillow draw the pictures for shared links (tools/card.py)
RUN apk add --no-cache python3 py3-pillow
COPY server.js ladder.js roundup.js features.js profiles.js bookings.js traffic.js commentary.js reactions.js stories.js share.js push.js sw.js icon-180.png icon-192.png icon-512.png icon-mask.png icon-badge.png weather.js venues.json rules.js ask.js awards.js secret.enc app.js pages.js medal.js news.js articles.js index.html styles.css favicon.svg logo.webp hero-player.webp howto-activate.mp4 howto-activate-poster.webp howto-challenge.mp4 howto-challenge-poster.webp howto-result.mp4 howto-result-poster.webp card.jpg ./
COPY sample ./sample
COPY tools/secret.js tools/card.py ./tools/
# Share links' pictures are drawn by tools/card.py in the site's own fonts
COPY fonts ./fonts
# Player profiles are kept in /app/profiles: mount a persistent volume there (Coolify: Persistent Storage)
RUN mkdir -p /app/profiles
# Without SHEET_ID the site shows the made-up sample ladder. Set in Coolify:
#   SHEET_ID                the ladder sheet's ID (from its URL)
#   GOOGLE_SERVICE_ACCOUNT  optional: a service account key (JSON) the sheet is shared with, so the sheet can stay private
#   ADMIN_KEY               the password for the Director's #/checks page
#   BADGE_SECRET            the key that unlocks secret.enc (the badge rules)
#   BADGE_PAGE_KEY          the password for the owner's #/badges page
ENV NODE_ENV=production PORT=80
EXPOSE 80
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1/health || exit 1
CMD ["node", "server.js"]
