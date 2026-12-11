FROM node:26-alpine AS build
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY web/package.json web/
COPY mobile/package.json mobile/
RUN npm ci
COPY shared shared
COPY web web
RUN npm run db:generate -w web
# These only let the build load the code; real values come from the environment at run time.
RUN DATABASE_URL=postgresql://x:x@localhost/x JWT_SECRET=build-only-build-only-build-only-xx \
    TOTP_ENC_KEY=0000000000000000000000000000000000000000000000000000000000000000 \
    APP_ORIGIN=http://localhost CRON_SECRET=build-only-build-only-build-only-xx \
    QR_SECRET=build-only-build-only-build-only-xx S3_ENDPOINT=http://localhost S3_BUCKET=x \
    S3_ACCESS_KEY=xxx S3_SECRET_KEY=xxxxxxxx S3_REGION=x \
    npm run build -w web

FROM node:26-alpine AS run
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/web/.next/standalone ./
COPY --from=build /app/web/.next/static web/.next/static
USER node
EXPOSE 3000
CMD ["node", "web/server.js"]
