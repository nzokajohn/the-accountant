#!/bin/bash
# Close terminal window automatically on exit
cd "$(dirname "$0")"

echo "=================================================="
echo "   The Accountant App - Launcher"
echo "=================================================="
echo ""

# Free up ports if lingering from previous run
lsof -ti :3001 | xargs kill -9 2>/dev/null
lsof -ti :5173 | xargs kill -9 2>/dev/null
lsof -ti :5174 | xargs kill -9 2>/dev/null

# Start backend server
echo "Starting Backend Server..."
cd backend
if [ ! -d "node_modules" ]; then
  echo "Installing Backend Dependencies..."
  npm install
fi
npm run dev &
BACKEND_PID=$!
cd ..

# Start frontend server
echo "Starting Frontend Server..."
cd frontend
if [ ! -d "node_modules" ]; then
  echo "Installing Frontend Dependencies..."
  npm install
fi
npm run dev &
FRONTEND_PID=$!
cd ..

echo ""
echo "App is starting..."
echo "- Frontend: http://localhost:5173"
echo "- Backend:  http://localhost:3001"
echo ""
echo "Browser will open automatically in a few seconds..."
echo "Press [Ctrl+C] to stop all services."
echo "=================================================="

# Wait for frontend to be ready, then open browser automatically
(sleep 4 && open http://localhost:5173) &

# Trap SIGINT (Ctrl+C) and terminate background processes
cleanup() {
  echo ""
  echo "Shutting down servers..."
  kill $BACKEND_PID $FRONTEND_PID 2>/dev/null
  wait $BACKEND_PID $FRONTEND_PID 2>/dev/null
  echo "Done. Goodbye!"
  exit 0
}
trap cleanup SIGINT SIGTERM EXIT

# Wait on background processes
wait $BACKEND_PID $FRONTEND_PID
