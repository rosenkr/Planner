FROM node:24-alpine AS development
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY vite.config.ts tsconfig.json tsr.config.json ./
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--strictPort"]

FROM development AS build
RUN npm run build

# Railway runs pre-deploy and start commands from the same image.
FROM flyway/flyway:13.12.2-alpine AS production
RUN apk add --no-cache libstdc++
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=build /app/.output ./.output
COPY src/db/migrations/*.sql src/recovery/*.sql /flyway/sql/
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    FLYWAY_LOCATIONS=filesystem:/flyway/sql \
    FLYWAY_VALIDATE_MIGRATION_NAMING=true
ENTRYPOINT []
CMD ["node", ".output/server/index.mjs"]
