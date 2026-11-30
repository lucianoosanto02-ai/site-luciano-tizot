#!/bin/bash
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
if ! curl -s -o /dev/null http://localhost:3000; then
  echo "Ligando o site..."
  nohup npm start > servidor.log 2>&1 &
  for i in $(seq 1 30); do sleep 1; curl -s -o /dev/null http://localhost:3000 && break; done
fi
open http://localhost:3000
echo "Site aberto. Pode fechar esta janela."
