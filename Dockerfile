# Immagine unica: build web + api, Fastify serve anche i file statici.
# Da completare in fase 2/3 quando api e web saranno implementati.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json ./
COPY packages/payroll/package.json packages/payroll/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm install --workspaces --include-workspace-root
COPY . .
RUN npm run build --workspace=@cedolini/web && npm run build --workspace=@cedolini/api
# api gira da sorgenti TypeScript via tsx (workspace payroll incluso)

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/src ./apps/api/src
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY db ./db
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY packages/payroll ./packages/payroll
EXPOSE 3000
CMD ["node_modules/.bin/tsx", "apps/api/src/index.ts"]
