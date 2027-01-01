FROM node:22-alpine
ENV TZ=Europe/Berlin NODE_ENV=production
RUN apk add --no-cache tzdata
WORKDIR /app
COPY VERSION ./
COPY server ./server
COPY public ./public
EXPOSE 8087 5514
CMD ["node", "--no-warnings", "server/index.js"]
