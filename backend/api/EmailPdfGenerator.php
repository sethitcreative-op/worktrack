<?php
// backend/api/EmailPdfGenerator.php
// Self-contained pure-PHP PDF 1.4 generator for archiving sent emails without external dependencies.

class EmailPdfGenerator
{
    private const PAGE_WIDTH = 595.28;  // A4 width in points
    private const PAGE_HEIGHT = 841.89; // A4 height in points
    private const MARGIN_X = 42.0;
    private const MARGIN_TOP = 42.0;
    private const MARGIN_BOTTOM = 52.0;

    /** @var string[] */
    private array $pages = [];
    private int $currentPage = -1;
    private float $y = 0.0;
    private float $contentWidth;

    /** @var array<string, array{objNum:int, width:int, height:int}> */
    private array $images = [];

    /** @var array<string, array<int, int>> */
    private static array $charWidths = [];

    public function __construct()
    {
        $this->contentWidth = self::PAGE_WIDTH - (self::MARGIN_X * 2);
        self::initFontMetrics();
    }

    /**
     * Generate a styled PDF binary string for a sent email record.
     */
    public static function renderEmail(array $data): string
    {
        $pdf = new self();
        return $pdf->build($data);
    }

    private function build(array $data): string
    {
        $fromEmail = (string)($data['from_email'] ?? '');
        $recipient = (string)($data['recipient'] ?? '');
        $subject = (string)($data['subject'] ?? '(No Subject)');
        $messageHtml = (string)($data['message_html'] ?? '');
        $sentAt = (string)($data['sent_at'] ?? date('M d, Y h:i A'));
        $attachmentName = (string)($data['attachment_name'] ?? '');
        $attachmentSize = (int)($data['attachment_size'] ?? 0);
        $logoPath = (string)($data['logo_path'] ?? '');

        $this->addPage();

        // Register embedded logo if it is a valid JPEG
        $logoKey = null;
        $logoRatio = 1.0;
        if ($logoPath !== '' && is_file($logoPath)) {
            $imgInfo = @getimagesize($logoPath);
            if ($imgInfo && $imgInfo[2] === IMAGETYPE_JPEG && $imgInfo[0] > 0 && $imgInfo[1] > 0) {
                $logoKey = 'Im1';
                $this->images[$logoKey] = [
                    'path' => $logoPath,
                    'width' => (int)$imgInfo[0],
                    'height' => (int)$imgInfo[1],
                    'channels' => (int)($imgInfo['channels'] ?? 3),
                ];
                $logoRatio = $imgInfo[0] / $imgInfo[1];
            }
        }

        // 1. Header Banner
        $bannerHeight = 66.0;
        $bannerTop = $this->y;
        $this->drawRect(self::MARGIN_X, $bannerTop, $this->contentWidth, $bannerHeight, [15, 23, 42], null);

        $titleX = self::MARGIN_X + 18;
        if ($logoKey !== null) {
            $imgH = 34.0;
            $imgW = min(90.0, $imgH * $logoRatio);
            $imgY = $bannerTop + ($bannerHeight - $imgH) / 2.0;
            $this->drawImage($logoKey, self::MARGIN_X + 16, $imgY, $imgW, $imgH);
            $titleX = self::MARGIN_X + 16 + $imgW + 12;
        }

        $this->drawText($titleX, $bannerTop + 26, 'WorkTrack', 'F2', 16.0, [255, 255, 255]);
        $this->drawText($titleX, $bannerTop + 44, 'Sent Email Archive', 'F1', 9.5, [148, 163, 184]);

        $dateBadge = $this->toWinAnsi($sentAt);
        $dateWidth = $this->getTextWidth($dateBadge, 'F1', 8.5);
        $this->drawText(
            self::MARGIN_X + $this->contentWidth - 16 - $dateWidth,
            $bannerTop + 36,
            $dateBadge,
            'F1',
            8.5,
            [203, 213, 225]
        );

        $this->y = $bannerTop + $bannerHeight + 16;

        // 2. Metadata Card
        $metaRows = [
            ['label' => 'Subject', 'value' => $subject, 'bold' => true],
            ['label' => 'From', 'value' => $fromEmail, 'bold' => false],
            ['label' => 'To', 'value' => $recipient, 'bold' => false],
            ['label' => 'Sent At', 'value' => $sentAt, 'bold' => false],
        ];
        if ($attachmentName !== '') {
            $attText = $attachmentName;
            if ($attachmentSize > 0) {
                $attText .= ' (' . self::formatBytes($attachmentSize) . ')';
            }
            $metaRows[] = ['label' => 'Attachment', 'value' => $attText, 'bold' => false];
        }

        $labelColWidth = 74.0;
        $valueColWidth = $this->contentWidth - 28 - $labelColWidth;
        $wrappedMeta = [];
        $cardHeight = 20.0;
        foreach ($metaRows as $row) {
            $fontKey = $row['bold'] ? 'F2' : 'F1';
            $lines = $this->wrapPlainText($row['value'], $fontKey, 9.5, $valueColWidth);
            if (empty($lines)) {
                $lines = [''];
            }
            $wrappedMeta[] = [
                'label' => $row['label'],
                'lines' => $lines,
                'font' => $fontKey,
            ];
            $cardHeight += max(1, count($lines)) * 13.5 + 3.0;
        }

        $cardTop = $this->y;
        $this->drawRect(self::MARGIN_X, $cardTop, $this->contentWidth, $cardHeight, [248, 250, 252], [226, 232, 240]);

        $metaY = $cardTop + 18.0;
        foreach ($wrappedMeta as $row) {
            $this->drawText(self::MARGIN_X + 14, $metaY, $row['label'] . ':', 'F2', 9.0, [100, 116, 139]);
            foreach ($row['lines'] as $lineIdx => $lineText) {
                $this->drawText(
                    self::MARGIN_X + 14 + $labelColWidth,
                    $metaY + ($lineIdx * 13.5),
                    $lineText,
                    $row['font'],
                    9.5,
                    [15, 23, 42]
                );
            }
            $metaY += count($row['lines']) * 13.5 + 3.0;
        }

        $this->y = $cardTop + $cardHeight + 18.0;

        // Divider + Section Label
        $this->drawText(self::MARGIN_X, $this->y, 'MESSAGE BODY', 'F2', 8.0, [100, 116, 139]);
        $this->y += 6.0;
        $this->drawLine(self::MARGIN_X, $this->y, self::MARGIN_X + $this->contentWidth, $this->y, [226, 232, 240], 0.75);
        $this->y += 16.0;

        // 3. Render HTML Message Body
        $blocks = $this->parseHtmlBlocks($messageHtml);
        if (empty($blocks)) {
            $blocks = [['type' => 'p', 'indent' => 0, 'prefix' => '', 'runs' => [['text' => '(Empty message body)', 'bold' => false, 'italic' => true, 'underline' => false, 'color' => [100, 116, 139]]]]];
        }

        foreach ($blocks as $block) {
            $this->renderRichBlock($block);
        }

        // 4. Add Footers to all pages
        $totalPages = count($this->pages);
        $year = date('Y');
        for ($i = 0; $i < $totalPages; $i++) {
            $this->currentPage = $i;
            $footerY = self::PAGE_HEIGHT - 28.0;
            $this->drawLine(self::MARGIN_X, $footerY - 10.0, self::MARGIN_X + $this->contentWidth, $footerY - 10.0, [226, 232, 240], 0.5);
            $footerLeft = "(c) {$year} WorkTrack. All rights reserved. - Archived Sent Email";
            $this->drawText(self::MARGIN_X, $footerY, $footerLeft, 'F1', 8.0, [148, 163, 184]);
            $pageStr = 'Page ' . ($i + 1) . ' of ' . $totalPages;
            $pageW = $this->getTextWidth($pageStr, 'F1', 8.0);
            $this->drawText(self::MARGIN_X + $this->contentWidth - $pageW, $footerY, $pageStr, 'F1', 8.0, [148, 163, 184]);
        }

        return $this->compilePdf();
    }

    private function addPage(): void
    {
        $this->pages[] = '';
        $this->currentPage = count($this->pages) - 1;
        $this->y = self::MARGIN_TOP;
    }

    private function ensureSpace(float $neededHeight): void
    {
        if ($this->y + $neededHeight > self::PAGE_HEIGHT - self::MARGIN_BOTTOM) {
            $this->addPage();
        }
    }

    private function appendCmd(string $cmd): void
    {
        $this->pages[$this->currentPage] .= $cmd . "\n";
    }

    private function pdfY(float $topY): float
    {
        return self::PAGE_HEIGHT - $topY;
    }

    private function drawRect(float $x, float $topY, float $w, float $h, ?array $fillRgb, ?array $strokeRgb, float $lineWidth = 0.75): void
    {
        $bottomY = $this->pdfY($topY + $h);
        $parts = ["q"];
        if ($fillRgb !== null) {
            $parts[] = sprintf('%.3F %.3F %.3F rg', $fillRgb[0] / 255, $fillRgb[1] / 255, $fillRgb[2] / 255);
        }
        if ($strokeRgb !== null) {
            $parts[] = sprintf('%.2F w', $lineWidth);
            $parts[] = sprintf('%.3F %.3F %.3F RG', $strokeRgb[0] / 255, $strokeRgb[1] / 255, $strokeRgb[2] / 255);
        }
        $op = ($fillRgb !== null && $strokeRgb !== null) ? 'B' : ($fillRgb !== null ? 'f' : 'S');
        $parts[] = sprintf('%.2F %.2F %.2F %.2F re %s', $x, $bottomY, $w, $h, $op);
        $parts[] = "Q";
        $this->appendCmd(implode(' ', $parts));
    }

    private function drawLine(float $x1, float $y1, float $x2, float $y2, array $rgb, float $lineWidth = 0.75): void
    {
        $cmd = sprintf(
            'q %.2F w %.3F %.3F %.3F RG %.2F %.2F m %.2F %.2F l S Q',
            $lineWidth,
            $rgb[0] / 255,
            $rgb[1] / 255,
            $rgb[2] / 255,
            $x1,
            $this->pdfY($y1),
            $x2,
            $this->pdfY($y2)
        );
        $this->appendCmd($cmd);
    }

    private function drawImage(string $key, float $x, float $topY, float $w, float $h): void
    {
        $bottomY = $this->pdfY($topY + $h);
        $cmd = sprintf('q %.2F 0 0 %.2F %.2F %.2F cm /%s Do Q', $w, $h, $x, $bottomY, $key);
        $this->appendCmd($cmd);
    }

    private function drawText(float $x, float $baselineTopY, string $text, string $fontKey, float $fontSize, array $rgb, bool $underline = false): void
    {
        $winText = $this->toWinAnsi($text);
        $escaped = $this->escapePdfString($winText);
        $py = $this->pdfY($baselineTopY);
        $cmd = sprintf(
            'q BT /%s %.2F Tf %.3F %.3F %.3F rg 1 0 0 1 %.2F %.2F Tm (%s) Tj ET Q',
            $fontKey,
            $fontSize,
            $rgb[0] / 255,
            $rgb[1] / 255,
            $rgb[2] / 255,
            $x,
            $py,
            $escaped
        );
        $this->appendCmd($cmd);

        if ($underline && trim($winText) !== '') {
            $w = $this->getTextWidth($winText, $fontKey, $fontSize);
            $this->drawLine($x, $baselineTopY + 1.5, $x + $w, $baselineTopY + 1.5, $rgb, 0.6);
        }
    }

    /**
     * Parse limited HTML email body into blocks of inline styled runs.
     *
     * @return array<int, array{type:string, indent:float, prefix:string, runs:array}>
     */
    private function parseHtmlBlocks(string $html): array
    {
        $trimmed = trim($html);
        if ($trimmed === '') {
            return [];
        }

        // Normalize <br> variations
        $wrapped = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body>' . $trimmed . '</body></html>';
        $prevUseErrors = libxml_use_internal_errors(true);
        $dom = new DOMDocument();
        $loaded = $dom->loadHTML($wrapped, LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);
        libxml_clear_errors();
        libxml_use_internal_errors($prevUseErrors);

        if (!$loaded) {
            return [[
                'type' => 'p',
                'indent' => 0.0,
                'prefix' => '',
                'runs' => [[
                    'text' => trim(strip_tags($html)),
                    'bold' => false,
                    'italic' => false,
                    'underline' => false,
                    'color' => [51, 65, 85],
                ]],
            ]];
        }

        $body = $dom->getElementsByTagName('body')->item(0);
        if (!$body) {
            return [];
        }

        $blocks = [];
        $currentRuns = [];
        $defaultStyle = [
            'bold' => false,
            'italic' => false,
            'underline' => false,
            'color' => [51, 65, 85],
        ];

        $flushCurrent = function () use (&$blocks, &$currentRuns) {
            if (!empty($currentRuns)) {
                $blocks[] = [
                    'type' => 'p',
                    'indent' => 0.0,
                    'prefix' => '',
                    'runs' => $currentRuns,
                ];
                $currentRuns = [];
            }
        };

        $walk = function (DOMNode $node, array $style, int $listDepth = 0, ?string $listType = null, int &$listCounter = 0) use (&$walk, &$blocks, &$currentRuns, $flushCurrent) {
            if ($node->nodeType === XML_TEXT_NODE) {
                $txt = preg_replace('/[ \t\r\n]+/', ' ', $node->nodeValue ?? '');
                if ($txt !== '') {
                    $currentRuns[] = array_merge($style, ['text' => $txt]);
                }
                return;
            }

            if ($node->nodeType !== XML_ELEMENT_NODE) {
                return;
            }

            $tag = strtolower($node->nodeName);
            if ($tag === 'style' || $tag === 'script' || $tag === 'head') {
                return;
            }

            if ($tag === 'br') {
                $currentRuns[] = array_merge($style, ['text' => "\n"]);
                return;
            }

            $nextStyle = $style;
            if ($tag === 'b' || $tag === 'strong' || $tag === 'h1' || $tag === 'h2' || $tag === 'h3' || $tag === 'h4') {
                $nextStyle['bold'] = true;
            }
            if ($tag === 'i' || $tag === 'em') {
                $nextStyle['italic'] = true;
            }
            if ($tag === 'u') {
                $nextStyle['underline'] = true;
            }
            if ($tag === 'a') {
                $nextStyle['underline'] = true;
                $nextStyle['color'] = [37, 99, 235];
            }

            if ($tag === 'ul' || $tag === 'ol') {
                $flushCurrent();
                $counter = 0;
                foreach ($node->childNodes as $child) {
                    $walk($child, $nextStyle, $listDepth + 1, $tag, $counter);
                }
                $flushCurrent();
                return;
            }

            if ($tag === 'li') {
                $flushCurrent();
                $listCounter++;
                $prefix = ($listType === 'ol') ? ($listCounter . '. ') : '- ';
                $liRuns = [];
                $savedRuns = $currentRuns;
                $currentRuns = [];
                $dummy = 0;
                foreach ($node->childNodes as $child) {
                    $walk($child, $nextStyle, $listDepth, $listType, $dummy);
                }
                $liRuns = $currentRuns;
                $currentRuns = $savedRuns;
                $blocks[] = [
                    'type' => 'li',
                    'indent' => max(1, $listDepth) * 14.0,
                    'prefix' => $prefix,
                    'runs' => $liRuns,
                ];
                return;
            }

            $isBlock = in_array($tag, ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'], true);
            if ($isBlock) {
                $flushCurrent();
                $dummy = 0;
                foreach ($node->childNodes as $child) {
                    $walk($child, $nextStyle, $listDepth, $listType, $dummy);
                }
                $flushCurrent();
                return;
            }

            $dummy = 0;
            foreach ($node->childNodes as $child) {
                $walk($child, $nextStyle, $listDepth, $listType, $dummy);
            }
        };

        $dummy = 0;
        foreach ($body->childNodes as $child) {
            $walk($child, $defaultStyle, 0, null, $dummy);
        }
        $flushCurrent();

        // Filter completely empty blocks while preserving intentional <br> spacing
        return array_values(array_filter($blocks, function ($b) {
            foreach ($b['runs'] as $r) {
                if (trim($r['text']) !== '' || $r['text'] === "\n") {
                    return true;
                }
            }
            return false;
        }));
    }

    private function renderRichBlock(array $block): void
    {
        $fontSize = 10.5;
        $lineHeight = 15.5;
        $indent = (float)($block['indent'] ?? 0.0);
        $prefix = (string)($block['prefix'] ?? '');
        $prefixW = $prefix !== '' ? $this->getTextWidth($prefix, 'F2', $fontSize) : 0.0;
        $maxWidth = $this->contentWidth - $indent - $prefixW;

        // Convert runs into word/newline tokens
        $tokens = [];
        foreach ($block['runs'] as $run) {
            $rawText = str_replace("\r", '', (string)$run['text']);
            $fontKey = $this->resolveFontKey(!empty($run['bold']), !empty($run['italic']));
            $underline = !empty($run['underline']);
            $color = $run['color'] ?? [51, 65, 85];

            $segments = explode("\n", $rawText);
            foreach ($segments as $segIdx => $seg) {
                if ($segIdx > 0) {
                    $tokens[] = ['newline' => true];
                }
                if ($seg === '') {
                    continue;
                }
                $parts = preg_split('/(\s+)/', $seg, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY);
                foreach ($parts as $part) {
                    $tokens[] = [
                        'newline' => false,
                        'text' => $part,
                        'isSpace' => trim($part) === '',
                        'font' => $fontKey,
                        'underline' => $underline,
                        'color' => $color,
                    ];
                }
            }
        }

        // Lay out tokens into visual lines
        $lines = [[]];
        $lineWidths = [0.0];
        $lineIdx = 0;

        foreach ($tokens as $tok) {
            if (!empty($tok['newline'])) {
                $lineIdx++;
                $lines[$lineIdx] = [];
                $lineWidths[$lineIdx] = 0.0;
                continue;
            }

            $tokText = $this->toWinAnsi($tok['text']);
            if ($tok['isSpace'] && empty($lines[$lineIdx])) {
                continue;
            }

            $tokW = $this->getTextWidth($tokText, $tok['font'], $fontSize);
            if (!empty($lines[$lineIdx]) && ($lineWidths[$lineIdx] + $tokW > $maxWidth)) {
                if ($tok['isSpace']) {
                    continue;
                }
                $lineIdx++;
                $lines[$lineIdx] = [];
                $lineWidths[$lineIdx] = 0.0;
            }

            // If a single long word exceeds maxWidth on an empty line, split it by characters
            if (empty($lines[$lineIdx]) && $tokW > $maxWidth) {
                $chars = str_split($tokText);
                $chunk = '';
                foreach ($chars as $ch) {
                    $testW = $this->getTextWidth($chunk . $ch, $tok['font'], $fontSize);
                    if ($chunk !== '' && $testW > $maxWidth) {
                        $lines[$lineIdx][] = array_merge($tok, ['text' => $chunk]);
                        $lineWidths[$lineIdx] = $this->getTextWidth($chunk, $tok['font'], $fontSize);
                        $lineIdx++;
                        $lines[$lineIdx] = [];
                        $lineWidths[$lineIdx] = 0.0;
                        $chunk = $ch;
                    } else {
                        $chunk .= $ch;
                    }
                }
                if ($chunk !== '') {
                    $lines[$lineIdx][] = array_merge($tok, ['text' => $chunk]);
                    $lineWidths[$lineIdx] = $this->getTextWidth($chunk, $tok['font'], $fontSize);
                }
                continue;
            }

            $lines[$lineIdx][] = array_merge($tok, ['text' => $tokText]);
            $lineWidths[$lineIdx] += $tokW;
        }

        // Draw each line
        foreach ($lines as $idx => $lineTokens) {
            $this->ensureSpace($lineHeight);
            $cursorX = self::MARGIN_X + $indent;
            if ($idx === 0 && $prefix !== '') {
                $this->drawText($cursorX, $this->y, $prefix, 'F2', $fontSize, [15, 23, 42]);
            }
            $cursorX += $prefixW;

            foreach ($lineTokens as $tok) {
                $this->drawText(
                    $cursorX,
                    $this->y,
                    $tok['text'],
                    $tok['font'],
                    $fontSize,
                    $tok['color'],
                    !empty($tok['underline'])
                );
                $cursorX += $this->getTextWidth($tok['text'], $tok['font'], $fontSize);
            }
            $this->y += $lineHeight;
        }

        $this->y += ($block['type'] === 'li') ? 3.5 : 6.0;
    }

    private function wrapPlainText(string $text, string $fontKey, float $fontSize, float $maxWidth): array
    {
        $win = $this->toWinAnsi(trim(preg_replace('/\s+/', ' ', $text)));
        if ($win === '') {
            return [];
        }
        $words = explode(' ', $win);
        $lines = [];
        $current = '';

        foreach ($words as $word) {
            $candidate = ($current === '') ? $word : ($current . ' ' . $word);
            if ($this->getTextWidth($candidate, $fontKey, $fontSize) <= $maxWidth) {
                $current = $candidate;
            } else {
                if ($current !== '') {
                    $lines[] = $current;
                }
                if ($this->getTextWidth($word, $fontKey, $fontSize) > $maxWidth) {
                    $chunk = '';
                    foreach (str_split($word) as $ch) {
                        if ($chunk !== '' && $this->getTextWidth($chunk . $ch, $fontKey, $fontSize) > $maxWidth) {
                            $lines[] = $chunk;
                            $chunk = $ch;
                        } else {
                            $chunk .= $ch;
                        }
                    }
                    $current = $chunk;
                } else {
                    $current = $word;
                }
            }
        }
        if ($current !== '') {
            $lines[] = $current;
        }
        return $lines;
    }

    private function resolveFontKey(bool $bold, bool $italic): string
    {
        if ($bold && $italic) return 'F4';
        if ($bold) return 'F2';
        if ($italic) return 'F3';
        return 'F1';
    }

    private function toWinAnsi(string $text): string
    {
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $replacements = [
            "\u{2018}" => "'",
            "\u{2019}" => "'",
            "\u{201C}" => '"',
            "\u{201D}" => '"',
            "\u{2013}" => '-',
            "\u{2014}" => '-',
            "\u{2022}" => '-',
            "\u{2192}" => '->',
            "\u{00A0}" => ' ',
            "\u{2026}" => '...',
        ];
        $text = strtr($text, $replacements);
        if (function_exists('iconv')) {
            $converted = @iconv('UTF-8', 'Windows-1252//TRANSLIT//IGNORE', $text);
            if ($converted !== false) {
                return $converted;
            }
        }
        if (function_exists('mb_convert_encoding')) {
            return @mb_convert_encoding($text, 'Windows-1252', 'UTF-8');
        }
        return preg_replace('/[^\x20-\x7E]/', '?', $text);
    }

    private function escapePdfString(string $str): string
    {
        return str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $str);
    }

    private function getTextWidth(string $winAnsiText, string $fontKey, float $fontSize): float
    {
        $widths = self::$charWidths[$fontKey] ?? self::$charWidths['F1'];
        $total = 0;
        $len = strlen($winAnsiText);
        for ($i = 0; $i < $len; $i++) {
            $code = ord($winAnsiText[$i]);
            $total += $widths[$code] ?? 556;
        }
        return ($total * $fontSize) / 1000.0;
    }

    private function compilePdf(): string
    {
        $objects = [];
        $nextObj = 1;

        $catalogObj = $nextObj++;
        $pagesObj = $nextObj++;

        $fontObjs = [];
        $fontNames = [
            'F1' => 'Helvetica',
            'F2' => 'Helvetica-Bold',
            'F3' => 'Helvetica-Oblique',
            'F4' => 'Helvetica-BoldOblique',
        ];
        foreach ($fontNames as $alias => $baseFont) {
            $objId = $nextObj++;
            $fontObjs[$alias] = $objId;
            $objects[$objId] = "<< /Type /Font /Subtype /Type1 /BaseFont /{$baseFont} /Encoding /WinAnsiEncoding >>";
        }

        $imageObjs = [];
        foreach ($this->images as $alias => $img) {
            $raw = @file_get_contents($img['path']);
            if ($raw === false) {
                continue;
            }
            $cs = match ($img['channels']) {
                1 => '/DeviceGray',
                4 => '/DeviceCMYK',
                default => '/DeviceRGB',
            };
            $objId = $nextObj++;
            $imageObjs[$alias] = $objId;
            $objects[$objId] = "<< /Type /XObject /Subtype /Image /Width {$img['width']} /Height {$img['height']} /ColorSpace {$cs} /BitsPerComponent 8 /Filter /DCTDecode /Length " . strlen($raw) . " >>\nstream\n{$raw}\nendstream";
        }

        $fontResParts = [];
        foreach ($fontObjs as $alias => $objId) {
            $fontResParts[] = "/{$alias} {$objId} 0 R";
        }
        $xObjParts = [];
        foreach ($imageObjs as $alias => $objId) {
            $xObjParts[] = "/{$alias} {$objId} 0 R";
        }
        $resourcesDict = '<< /Font << ' . implode(' ', $fontResParts) . ' >>';
        if (!empty($xObjParts)) {
            $resourcesDict .= ' /XObject << ' . implode(' ', $xObjParts) . ' >>';
        }
        $resourcesDict .= ' >>';

        $pageObjIds = [];
        foreach ($this->pages as $pageStream) {
            $contentObjId = $nextObj++;
            $pageObjId = $nextObj++;
            $pageObjIds[] = $pageObjId;

            if (function_exists('gzcompress')) {
                $compressed = gzcompress($pageStream, 6);
                if ($compressed !== false) {
                    $objects[$contentObjId] = "<< /Filter /FlateDecode /Length " . strlen($compressed) . " >>\nstream\n{$compressed}\nendstream";
                } else {
                    $objects[$contentObjId] = "<< /Length " . strlen($pageStream) . " >>\nstream\n{$pageStream}\nendstream";
                }
            } else {
                $objects[$contentObjId] = "<< /Length " . strlen($pageStream) . " >>\nstream\n{$pageStream}\nendstream";
            }

            $objects[$pageObjId] = sprintf(
                '<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %.2F %.2F] /Resources %s /Contents %d 0 R >>',
                $pagesObj,
                self::PAGE_WIDTH,
                self::PAGE_HEIGHT,
                $resourcesDict,
                $contentObjId
            );
        }

        $kidsStr = implode(' ', array_map(fn($id) => "{$id} 0 R", $pageObjIds));
        $objects[$pagesObj] = "<< /Type /Pages /Kids [ {$kidsStr} ] /Count " . count($pageObjIds) . " >>";
        $objects[$catalogObj] = "<< /Type /Catalog /Pages {$pagesObj} 0 R >>";

        ksort($objects);

        $buffer = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        $offsets = [0 => 0];
        foreach ($objects as $id => $body) {
            $offsets[$id] = strlen($buffer);
            $buffer .= "{$id} 0 obj\n{$body}\nendobj\n";
        }

        $xrefOffset = strlen($buffer);
        $maxId = max(array_keys($objects));
        $buffer .= "xref\n0 " . ($maxId + 1) . "\n";
        $buffer .= "0000000000 65535 f \n";
        for ($i = 1; $i <= $maxId; $i++) {
            $off = $offsets[$i] ?? 0;
            $buffer .= sprintf("%010d 00000 n \n", $off);
        }

        $buffer .= "trailer\n<< /Size " . ($maxId + 1) . " /Root {$catalogObj} 0 R >>\n";
        $buffer .= "startxref\n{$xrefOffset}\n%%EOF\n";

        return $buffer;
    }

    private static function formatBytes(int $bytes): string
    {
        if ($bytes < 1024) return "{$bytes} B";
        if ($bytes < 1024 * 1024) return number_format($bytes / 1024, 1) . ' KB';
        return number_format($bytes / (1024 * 1024), 2) . ' MB';
    }

    private static function initFontMetrics(): void
    {
        if (!empty(self::$charWidths)) {
            return;
        }

        // Standard Helvetica (F1/F3) and Helvetica-Bold (F2/F4) character widths (0..255, WinAnsi)
        $regular = [
            32=>278,33=>278,34=>355,35=>556,36=>556,37=>889,38=>667,39=>191,40=>333,41=>333,
            42=>389,43=>584,44=>278,45=>333,46=>278,47=>278,48=>556,49=>556,50=>556,51=>556,
            52=>556,53=>556,54=>556,55=>556,56=>556,57=>556,58=>278,59=>278,60=>584,61=>584,
            62=>584,63=>556,64=>1015,65=>667,66=>667,67=>722,68=>722,69=>667,70=>611,71=>778,
            72=>722,73=>278,74=>500,75=>667,76=>556,77=>833,78=>722,79=>778,80=>667,81=>778,
            82=>722,83=>667,84=>611,85=>722,86=>667,87=>944,88=>667,89=>667,90=>611,91=>278,
            92=>278,93=>278,94=>469,95=>556,96=>333,97=>556,98=>556,99=>500,100=>556,101=>556,
            102=>278,103=>556,104=>556,105=>222,106=>222,107=>500,108=>222,109=>833,110=>556,
            111=>556,112=>556,113=>556,114=>333,115=>500,116=>278,117=>556,118=>500,119=>722,
            120=>500,121=>500,122=>500,123=>334,124=>260,125=>334,126=>584,169=>737,174=>737,
        ];

        $bold = [
            32=>278,33=>333,34=>474,35=>556,36=>556,37=>889,38=>722,39=>238,40=>333,41=>333,
            42=>389,43=>584,44=>278,45=>333,46=>278,47=>278,48=>556,49=>556,50=>556,51=>556,
            52=>556,53=>556,54=>556,55=>556,56=>556,57=>556,58=>333,59=>333,60=>584,61=>584,
            62=>584,63=>611,64=>975,65=>722,66=>722,67=>722,68=>722,69=>667,70=>611,71=>778,
            72=>722,73=>278,74=>556,75=>722,76=>611,77=>833,78=>722,79=>778,80=>667,81=>778,
            82=>722,83=>667,84=>611,85=>722,86=>667,87=>944,88=>667,89=>667,90=>611,91=>333,
            92=>278,93=>333,94=>584,95=>556,96=>333,97=>556,98=>611,99=>556,100=>611,101=>556,
            102=>333,103=>611,104=>611,105=>278,106=>278,107=>556,108=>278,109=>889,110=>611,
            111=>611,112=>611,113=>611,114=>389,115=>556,116=>333,117=>611,118=>556,119=>778,
            120=>556,121=>556,122=>500,123=>389,124=>280,125=>389,126=>584,169=>737,174=>737,
        ];

        self::$charWidths['F1'] = $regular;
        self::$charWidths['F3'] = $regular;
        self::$charWidths['F2'] = $bold;
        self::$charWidths['F4'] = $bold;
    }
}
