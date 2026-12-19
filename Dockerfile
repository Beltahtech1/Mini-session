FROM node:20-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p /data && chown -R node:node /app /data
ENV DATA_DIR=/data
USER node
EXPOSE 3000
CMD ["npm","start"]