# MCP Server Dockerfile
FROM node:18-alpine

LABEL maintainer="MCP Code Intelligence"
LABEL description="MCP server for AI-powered code understanding"

# Install system dependencies
RUN apk add --no-cache \
    git \
    python3 \
    make \
    g++ \
    sqlite

# Set working directory
WORKDIR /app

# Copy package files first for better layer caching
COPY package*.json ./
COPY tsconfig.json ./

# Install dependencies (including dev deps for build)
RUN npm ci && \
    npm cache clean --force

# Copy source code
COPY src/ ./src/

# Build TypeScript
RUN npm run build

# Remove dev dependencies after build
RUN npm prune --production

# Create data directory and set permissions for node user
RUN mkdir -p /data && \
    chown -R node:node /app /data && \
    chmod 777 /data

USER node

# Set environment
ENV NODE_ENV=production
ENV MCP_DATA_DIR=/data

# Run the server
CMD ["node", "dist/index.js"]
