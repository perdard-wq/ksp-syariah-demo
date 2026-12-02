FROM node:22-alpine AS base
WORKDIR /app
ENV TZ=Asia/Jakarta
RUN apk add --no-cache tzdata
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
RUN npm run build

EXPOSE 3000
# Terapkan migrasi SQL yang belum dijalankan, lalu start server
CMD ["sh", "-c", "npx prisma migrate deploy && npm run start"]
