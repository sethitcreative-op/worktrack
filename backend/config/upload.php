<?php
// backend/config/upload.php
// Strict, centralized upload validation and storage helpers.

require_once __DIR__ . '/env.php';

if (!function_exists('wtEnsureSafeUploadDir')) {
    function wtEnsureSafeUploadDir(string $dir, bool $denyAll = false): bool {
        if (!is_dir($dir)) {
            if (!@mkdir($dir, 0755, true) && !is_dir($dir)) {
                return false;
            }
        }
        $htaccess = rtrim($dir, '/\\') . '/.htaccess';
        if (!is_file($htaccess)) {
            if ($denyAll) {
                $rules = "Options -Indexes\nRequire all denied\n";
            } else {
                $rules = "Options -Indexes\n<FilesMatch \"\\.(php|phtml|php3|php4|php5|php7|php8|phar|pl|py|jsp|asp|sh|cgi|htaccess)$\">\n    Require all denied\n</FilesMatch>\n";
            }
            @file_put_contents($htaccess, $rules);
        }
        return is_dir($dir) && is_writable($dir);
    }
}

if (!function_exists('wtValidateAndStoreUpload')) {
    /**
     * Validate an uploaded file using finfo MIME sniffing + extension allowlist + size limit.
     *
     * @param array  $file           Entry from $_FILES
     * @param string $targetDir      Absolute destination directory
     * @param array  $allowedMimes   Map of MIME type => canonical safe extension (e.g. ['image/jpeg' => 'jpg'])
     * @param int    $maxBytes       Maximum allowed file size in bytes
     * @param string $prefix         Filename prefix
     * @param bool   $denyDirAccess  Whether directory .htaccess should deny all direct HTTP access
     * @param bool   $verifyImage    Require getimagesize() success for image types
     */
    function wtValidateAndStoreUpload(
        array $file,
        string $targetDir,
        array $allowedMimes,
        int $maxBytes = 5242880,
        string $prefix = 'file_',
        bool $denyDirAccess = false,
        bool $verifyImage = false
    ): array {
        $errorCode = $file['error'] ?? UPLOAD_ERR_NO_FILE;
        if ($errorCode !== UPLOAD_ERR_OK) {
            return ['ok' => false, 'error' => 'File upload failed. Please try again.'];
        }

        $tmpPath = (string)($file['tmp_name'] ?? '');
        if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
            return ['ok' => false, 'error' => 'Invalid uploaded file source.'];
        }

        $size = (int)($file['size'] ?? 0);
        if ($size <= 0) {
            return ['ok' => false, 'error' => 'Uploaded file is empty.'];
        }
        if ($size > $maxBytes) {
            $maxMb = round($maxBytes / (1024 * 1024), 1);
            return ['ok' => false, 'error' => "File size exceeds maximum limit of {$maxMb} MB."];
        }

        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $detectedMime = strtolower((string)$finfo->file($tmpPath));

        if (!isset($allowedMimes[$detectedMime])) {
            return ['ok' => false, 'error' => 'Unsupported or disallowed file type.'];
        }

        $clientExt = strtolower(pathinfo((string)($file['name'] ?? ''), PATHINFO_EXTENSION));
        $allowedExts = array_unique(array_values($allowedMimes));
        if ($clientExt === 'jpeg') {
            $clientExt = 'jpg';
        }
        if ($clientExt === '' || !in_array($clientExt, $allowedExts, true)) {
            return ['ok' => false, 'error' => 'Disallowed file extension.'];
        }

        if ($verifyImage && str_starts_with($detectedMime, 'image/')) {
            $imgInfo = @getimagesize($tmpPath);
            if ($imgInfo === false) {
                return ['ok' => false, 'error' => 'Uploaded file is not a valid image.'];
            }
        }

        if (!wtEnsureSafeUploadDir($targetDir, $denyDirAccess)) {
            return ['ok' => false, 'error' => 'Upload directory is not writable.'];
        }

        $safeExt = $allowedMimes[$detectedMime];
        $filename = $prefix . bin2hex(random_bytes(16)) . '.' . $safeExt;
        $destPath = rtrim($targetDir, '/\\') . DIRECTORY_SEPARATOR . $filename;

        if (!move_uploaded_file($tmpPath, $destPath)) {
            return ['ok' => false, 'error' => 'Failed to save uploaded file.'];
        }
        @chmod($destPath, 0644);

        return [
            'ok' => true,
            'filename' => $filename,
            'full_path' => $destPath,
            'mime' => $detectedMime,
            'size' => $size,
            'ext' => $safeExt,
        ];
    }
}

if (!function_exists('wtAllowedImageMimes')) {
    function wtAllowedImageMimes(): array {
        return [
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/gif' => 'gif',
            'image/webp' => 'webp',
        ];
    }
}

if (!function_exists('wtAllowedGovIdMimes')) {
    function wtAllowedGovIdMimes(): array {
        return [
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/gif' => 'gif',
            'image/webp' => 'webp',
            'application/pdf' => 'pdf',
        ];
    }
}

if (!function_exists('wtResolveContainedFile')) {
    function wtResolveContainedFile(string $baseDir, string $relativeOrName): ?string {
        if ($relativeOrName === '') {
            return null;
        }
        $clean = str_replace(['\\', "\0"], ['/', ''], ltrim($relativeOrName, '/\\'));
        if (str_contains($clean, '..')) {
            return null;
        }
        $realBase = realpath($baseDir);
        if ($realBase === false) {
            return null;
        }
        $candidate = $realBase . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $clean);
        $realCandidate = realpath($candidate);
        if ($realCandidate === false) {
            return null;
        }
        $prefix = rtrim($realBase, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        if (!str_starts_with($realCandidate, $prefix)) {
            return null;
        }
        return is_file($realCandidate) ? $realCandidate : null;
    }
}
