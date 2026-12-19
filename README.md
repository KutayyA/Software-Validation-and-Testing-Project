# ProjectHub
-ProjectHub is a platform you can track projects and have appointments
with your advisors.

## Needed Packages
- cors 2.8.6
- dotenv 18.0.10
- ejs 7.0.2
- express 5.3.0
- jsonwebtoken 9.0.3
- multer 2.5.0
- nodemon 1.19.4
- pg 8.23.1

run
```
npm install cors dotenv ejs express jsonwebtoken multer nodemon pg
```
inside src/backend

## Database
- ProjectHub uses postgresql database server for its data

## Usage
-run
```
npm run dev
```
inside src/backend

to start the app

NOTE: you need to have a .env inside src/backend to be able to access the database, the shema for it is inside the database directory. the .env file must correspond to all the keys src/backend/src/db.js wants.
