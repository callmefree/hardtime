# v0.1 服务端镜像：Node 24 直跑 TypeScript（无需构建期 tsc）。
# 构建上下文必须是仓库根目录（见 docker/docker-compose.yml 的 build.context: ..）。
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=9100 \
    PROTO_DIR=hot \
    WORLD_FILE=/data/world.json \
    RES_PROXY_ROOT=/cdnroot \
    RES_CONFIG_VER=94730 \
    TRAFFIC_LOG=off \
    ALLOW_GM=0 \
    NEW_ROLE_SKIP_PLOT=1

WORKDIR /workspace/hardtime

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY proto ./proto
COPY server ./server

RUN mkdir -p /data /backups /cdnroot && chown -R node:node /data /backups /cdnroot
USER node

EXPOSE 9100
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:9100/remote_data/config.ver').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.ts"]
