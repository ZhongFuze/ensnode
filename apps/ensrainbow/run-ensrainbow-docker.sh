docker run -d --name ensrainbow \
  --network host \
  -v /home/ubuntu/ensnode/apps/ensrainbow/data:/app/apps/ensrainbow/data \
  -e DB_SCHEMA_VERSION="3" \
  -e LABEL_SET_ID="subgraph" \
  -e LABEL_SET_VERSION="0" \
  -e PORT="3223" \
  ghcr.io/namehash/ensnode/ensrainbow:latest


docker run -d --name ensrainbow-ensv2 \
  --network host \
  -v /home/ubuntu/ensv2/apps/ensrainbow/data:/app/apps/ensrainbow/data \
  -e DB_SCHEMA_VERSION="3" \
  -e LABEL_SET_ID="subgraph" \
  -e LABEL_SET_VERSION="0" \
  -e PORT="3224" \
  ghcr.io/namehash/ensnode/ensrainbow:latest


docker run -d --name ensrainbow \
  --network host \
  -v /home/ubuntu/ensnode/apps/ensrainbow/data-searchlight:/app/apps/ensrainbow/data \
  -e DB_SCHEMA_VERSION="3" \
  -e LABEL_SET_ID="searchlight" \
  -e LABEL_SET_VERSION="1" \
  -e PORT="3223" \
  ghcr.io/namehash/ensnode/ensrainbow:latest
