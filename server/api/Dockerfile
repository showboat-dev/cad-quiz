FROM python:3.12-alpine
WORKDIR /app
COPY api.py /app/api.py
ENV DB_PATH=/data/cadquiz.db PORT=8000 PYTHONUNBUFFERED=1
VOLUME ["/data"]
EXPOSE 8000
CMD ["python", "/app/api.py"]
