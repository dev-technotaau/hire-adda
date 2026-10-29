# Development Dockerfile with hot reload
FROM node:24-alpine3.24

WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm install

# Copy source (will be overwritten by volume mount)
COPY . .

# Expose port
EXPOSE 3000

# Start with dev server
CMD ["npm", "run", "dev"]
