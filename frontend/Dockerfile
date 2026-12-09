# Image Nginx "unprivileged" : tourne en utilisateur non root, écoute sur 8080
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.js icons.js style.css /usr/share/nginx/html/
EXPOSE 8080
