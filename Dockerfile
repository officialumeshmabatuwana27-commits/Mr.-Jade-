FROM node:20-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

RUN mkdir -p /app/data /app/auth_info_baileys && chmod -R 777 /app/data /app/auth_info_baileys

ENV PORT=7860
EXPOSE 7860

CMD ["node", "server.js"]
