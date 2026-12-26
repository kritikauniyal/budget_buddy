#!/usr/bin/env bash
# Exit immediately if a command exits with a non-zero status
set -o errexit

echo "==> Preparing production build for Render..."

# If node and npm exist, build fresh frontend bundle
if command -v npm &> /dev/null; then
  echo "==> Building fresh frontend bundle with npm..."
  npm --prefix frontend install
  RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1 UV_THREADPOOL_SIZE=1 npm --prefix frontend run build
else
  echo "==> npm command not found; using committed frontend dist assets."
fi

# Ensure static dist folder exists cleanly in backend without stale hashed chunks
rm -rf backend/app/static/dist
mkdir -p backend/app/static/dist
if [ -d "frontend/dist" ]; then
  echo "==> Syncing frontend dist to backend static..."
  cp -r frontend/dist/* backend/app/static/dist/
fi

echo "==> Installing Python backend dependencies..."
pip install --upgrade pip
pip install -r backend/requirements.txt

echo "==> Build complete! Frontend and backend are ready."

