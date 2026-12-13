# The landing page: Caddy with the site's files baked in, so each deploy that changes them builds a
# new image and replaces the container (a bind mount would keep pointing at the old checkout).
FROM caddy:2
COPY deploy/site.Caddyfile /etc/caddy/Caddyfile
COPY apps/web/public /srv/site
