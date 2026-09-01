FROM node:22-slim
WORKDIR /app
COPY package.json voice-server.mjs set-password.mjs ./
COPY data ./data
ENV VOICE_PORT=8787
EXPOSE 8787
CMD ["node", "voice-server.mjs"]
