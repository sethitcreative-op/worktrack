<?php
// backend/config/html_sanitizer.php
// Strict allowlist HTML sanitizer using DOMDocument (removes all scripts, styles, SVGs, event handlers, and unsafe URLs).

if (!function_exists('wtSanitizeHtml')) {
    function wtSanitizeHtml(string $html): string {
        $html = trim($html);
        if ($html === '') {
            return '';
        }

        if (!class_exists('DOMDocument')) {
            return nl2br(htmlspecialchars(strip_tags($html), ENT_QUOTES, 'UTF-8'));
        }

        $allowedTags = [
            'br', 'b', 'i', 'u', 'strong', 'em', 'div', 'p', 'span', 'ul', 'li', 'ol', 'a',
        ];
        $dropContentTags = [
            'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link', 'base', 'noscript',
        ];

        $dom = new DOMDocument('1.0', 'UTF-8');
        $prev = libxml_use_internal_errors(true);
        $wrapped = '<!DOCTYPE html><html><body>' . mb_convert_encoding($html, 'HTML-ENTITIES', 'UTF-8') . '</body></html>';
        $dom->loadHTML($wrapped, LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);

        $body = $dom->getElementsByTagName('body')->item(0);
        if (!$body) {
            return nl2br(htmlspecialchars(strip_tags($html), ENT_QUOTES, 'UTF-8'));
        }

        $sanitizeNode = null;
        $sanitizeNode = static function (DOMNode $node) use (&$sanitizeNode, $allowedTags, $dropContentTags): void {
            $children = [];
            foreach ($node->childNodes as $child) {
                $children[] = $child;
            }

            foreach ($children as $child) {
                if ($child instanceof DOMComment) {
                    $node->removeChild($child);
                    continue;
                }

                if ($child instanceof DOMElement) {
                    $tag = strtolower($child->nodeName);

                    if (in_array($tag, $dropContentTags, true)) {
                        $node->removeChild($child);
                        continue;
                    }

                    // Recurse first so nested nodes are sanitized before potential unwrapping
                    $sanitizeNode($child);

                    if (!in_array($tag, $allowedTags, true)) {
                        // Unwrap disallowed tag, keeping its sanitized children
                        while ($child->firstChild) {
                            $node->insertBefore($child->firstChild, $child);
                        }
                        $node->removeChild($child);
                        continue;
                    }

                    // Strip all attributes except safe href on <a>
                    $attrNames = [];
                    foreach ($child->attributes as $attr) {
                        $attrNames[] = $attr->nodeName;
                    }
                    foreach ($attrNames as $attrName) {
                        if ($tag === 'a' && strtolower($attrName) === 'href') {
                            $href = trim($child->getAttribute($attrName));
                            $scheme = strtolower((string)parse_url($href, PHP_URL_SCHEME));
                            $isSafe = in_array($scheme, ['http', 'https', 'mailto'], true);
                            if (!$isSafe) {
                                $child->removeAttribute($attrName);
                            } else {
                                $child->setAttribute('href', $href);
                                $child->setAttribute('rel', 'noopener noreferrer');
                                $child->setAttribute('target', '_blank');
                            }
                        } elseif ($tag === 'a' && in_array(strtolower($attrName), ['rel', 'target'], true)) {
                            continue;
                        } else {
                            $child->removeAttribute($attrName);
                        }
                    }
                }
            }
        };

        $sanitizeNode($body);

        $output = '';
        foreach ($body->childNodes as $child) {
            $output .= $dom->saveHTML($child);
        }
        return $output;
    }
}
