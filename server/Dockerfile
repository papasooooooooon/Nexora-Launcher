# Постоянный сервер аккаунтов NEXORA: docker build -t nexora-server server && docker run -p 8787:8787 -v nexora-data:/data nexora-server
FROM node:22-alpine
WORKDIR /app
COPY server.js .
ENV PORT=8787 HOST=0.0.0.0 DATA_FILE=/data/data.json
VOLUME /data
EXPOSE 8787
CMD ["node", "server.js"]
