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
    sqlite \
    curl \
    openjdk17-jre-headless

# Install Eclipse JDT Language Server
RUN mkdir -p /opt/jdt-ls && \
    curl -fSL "https://download.eclipse.org/jdtls/milestones/1.40.0/jdt-language-server-1.40.0-202409261450.tar.gz" \
      -o /tmp/jdt-ls.tar.gz && \
    tar -xzf /tmp/jdt-ls.tar.gz -C /opt/jdt-ls && \
    rm /tmp/jdt-ls.tar.gz

# Install Pyright language server globally
RUN npm install -g pyright

# Set working directory
WORKDIR /app

# Copy package files first for better layer caching
COPY packages/server/package*.json ./
COPY packages/server/tsconfig.json ./

# Install dependencies (including dev deps for build)
RUN npm ci && \
    npm cache clean --force

# Copy source code
COPY packages/server/src/ ./src/

# Copy schema
COPY schema/ ./schema/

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
