FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY src ./src
COPY public ./public
COPY db ./db
COPY openapi.yaml ./openapi.yaml
ENV NODE_ENV=development
EXPOSE 8080 9229
CMD ["npm", "run", "dev", "--", "--inspect=0.0.0.0:9229"]
