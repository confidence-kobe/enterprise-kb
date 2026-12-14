FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/claude-tools-kit ./packages/claude-tools-kit

# 跳过依赖的安装脚本：npm 会对带 binding.gyp 的 better-sqlite3 强行现场编译，
# 而精简镜像里没有 Python 和编译器。better-sqlite3 13 自带 Linux 预编译文件，不需要编译；
# 其余带安装脚本的只有 tesseract.js（打印赞助信息）和开发依赖 esbuild（最后会被删掉）。
# CI 的「Docker image build」任务会真正启动镜像、打开数据库，确认这一点没坏。
RUN npm ci --ignore-scripts

COPY tsconfig.json ./
COPY src ./src
COPY public ./public

RUN npm run build
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV PORT=8080
ENV STORAGE_PATH=/app/storage
ENV DB_PATH=/app/data/enterprise-kb.db
# 备份写入数据卷，容器重建后仍在
ENV BACKUP_DIR=/app/data/backups

WORKDIR /app

COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/public ./public

RUN mkdir -p /app/data /app/storage && chown -R node:node /app/data /app/storage

USER node

EXPOSE 8080
VOLUME ["/app/data", "/app/storage"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
