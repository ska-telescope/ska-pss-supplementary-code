# AT4-2501 candidate viewer image. Builds the front end, then serves it from the Python back end.
# Build context is kafka/ because the viewer installs the consumer package for its contract checks:
#   docker build -f kafka/viewer/Dockerfile -t pss-candidate-viewer:local kafka
FROM node:22-slim AS web
WORKDIR /web
COPY viewer/web/package.json viewer/web/package-lock.json viewer/web/.npmrc ./
RUN npm ci
COPY viewer/web/ ./
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
COPY consumer/pyproject.toml consumer/
COPY consumer/pss_sdp_consumer consumer/pss_sdp_consumer
COPY viewer/server/pyproject.toml viewer/server/
COPY viewer/server/pss_candidate_viewer viewer/server/pss_candidate_viewer
RUN pip install --no-cache-dir ./consumer ./viewer/server
COPY --from=web /web/dist /app/web/dist
EXPOSE 8000
# 0.0.0.0 so the published port reaches it; the installed package cannot find web/dist by itself
ENTRYPOINT ["pss-candidate-viewer", "--host", "0.0.0.0", "--static-dir", "/app/web/dist"]
