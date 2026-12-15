FROM node:26-alpine AS build
WORKDIR /site
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
RUN npm run build
FROM node:26-alpine
WORKDIR /app
COPY --from=build /site/dist ./dist
COPY --from=build /site/node_modules ./node_modules
COPY package.json server.js auth.js backup.js db.js prices.js commerce.js catalog.js gateway.js ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4174 DB_FILE=/data/che.sqlite
RUN mkdir /data /backups && chown node:node /data /backups
USER node
CMD ["node","server.js"]
