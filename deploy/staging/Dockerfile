FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV API_INTERNAL_URL=http://api:4000
ENV RAVEN_STAGING_MODE=true
ARG RAVEN_RELEASE_SHA=local
ENV NEXT_PUBLIC_RAVEN_RELEASE_SHA=$RAVEN_RELEASE_SHA
ENV NODE_ENV=production
RUN npm ci --include=dev && npm run build
