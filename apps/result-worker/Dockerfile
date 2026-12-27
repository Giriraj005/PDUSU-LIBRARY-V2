FROM mcr.microsoft.com/playwright:v1.63.0-jammy
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY security.js resultFetcher.js server.js ./
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]
