const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const uploadsDirectory = path.resolve(__dirname, "../uploads");

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        fs.mkdir(uploadsDirectory, { recursive: true }, (error) => {
            cb(error, uploadsDirectory);
        });
    },
    filename: (req, file, cb) => {
        const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_") || "submission";
        cb(null, `${Date.now()}-${crypto.randomUUID()}-${safeName}`);
    }
});

const upload = multer({ storage });

module.exports = upload;