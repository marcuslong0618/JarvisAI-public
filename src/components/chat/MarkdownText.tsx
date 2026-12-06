import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  parseMarkdown,
  type InlineSegment,
  type MarkdownBlock,
} from '@/utils/markdown';

type MarkdownTextProps = {
  content: string;
};

const MONOSPACE_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

function InlineText({
  segments,
  color,
  codeColor,
  codeBackground,
  boldWeight = '700',
}: {
  segments: readonly InlineSegment[];
  color: string;
  codeColor: string;
  codeBackground: string;
  boldWeight?: '600' | '700';
}) {
  return (
    <Text selectable style={{ color }}>
      {segments.map((segment, index) => {
        if (segment.type === 'bold') {
          return (
            <Text
              key={`${index}-bold`}
              style={{ color, fontWeight: boldWeight }}
            >
              {segment.text}
            </Text>
          );
        }
        if (segment.type === 'italic') {
          return (
            <Text key={`${index}-italic`} style={{ color, fontStyle: 'italic' }}>
              {segment.text}
            </Text>
          );
        }
        if (segment.type === 'code') {
          return (
            <Text
              key={`${index}-code`}
              style={{
                backgroundColor: codeBackground,
                color: codeColor,
                fontFamily: MONOSPACE_FONT,
                fontSize: 15,
              }}
            >
              {' '}
              {segment.text}{' '}
            </Text>
          );
        }
        return <Text key={`${index}-text`}>{segment.text}</Text>;
      })}
    </Text>
  );
}

function Block({
  block,
  textColor,
  codeColor,
  codeBackground,
  borderColor,
  secondaryColor,
}: {
  block: MarkdownBlock;
  textColor: string;
  codeColor: string;
  codeBackground: string;
  borderColor: string;
  secondaryColor: string;
}) {
  switch (block.type) {
    case 'heading': {
      const headingStyle =
        block.level === 1
          ? styles.heading1
          : block.level === 2
            ? styles.heading2
            : styles.heading3;
      return (
        <Text style={[headingStyle, { color: textColor }]}>
          {block.inline.map((segment) => segment.text).join('')}
        </Text>
      );
    }
    case 'paragraph':
      return (
        <InlineText
          boldWeight="600"
          codeBackground={codeBackground}
          codeColor={codeColor}
          color={textColor}
          segments={block.inline}
        />
      );
    case 'bullets':
      return (
        <View style={styles.list}>
          {block.items.map((item, index) => (
            <View key={`${block.key}-${index}`} style={styles.listRow}>
              <Text style={[styles.bullet, { color: secondaryColor }]}>•</Text>
              <View style={styles.listContent}>
                <InlineText
                  boldWeight="600"
                  codeBackground={codeBackground}
                  codeColor={codeColor}
                  color={textColor}
                  segments={item}
                />
              </View>
            </View>
          ))}
        </View>
      );
    case 'ordered':
      return (
        <View style={styles.list}>
          {block.items.map((item, index) => (
            <View key={`${block.key}-${index}`} style={styles.listRow}>
              <Text style={[styles.marker, { color: secondaryColor }]}>
                {item.marker}
              </Text>
              <View style={styles.listContent}>
                <InlineText
                  boldWeight="600"
                  codeBackground={codeBackground}
                  codeColor={codeColor}
                  color={textColor}
                  segments={item.inline}
                />
              </View>
            </View>
          ))}
        </View>
      );
    case 'quote':
      return (
        <View style={[styles.quote, { borderLeftColor: borderColor }]}>
          <InlineText
            boldWeight="600"
            codeBackground={codeBackground}
            codeColor={codeColor}
            color={secondaryColor}
            segments={block.inline}
          />
        </View>
      );
    case 'code':
      return (
        <View style={[styles.codeBlock, { backgroundColor: codeBackground }]}>
          {block.language !== null ? (
            <Text style={[styles.codeLanguage, { color: secondaryColor }]}>
              {block.language}
            </Text>
          ) : null}
          <ScrollView
            directionalLockEnabled
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.codeScroll}
          >
            <Text
              selectable
              style={[styles.codeText, { color: textColor }]}
            >
              {block.code}
            </Text>
          </ScrollView>
        </View>
      );
    case 'table':
      return (
        <ScrollView
          directionalLockEnabled
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator
          style={[styles.tableWrap, { borderColor }]}
          testID="markdown-table"
        >
          <View>
            <View
              style={[
                styles.tableRow,
                styles.tableHeaderRow,
                { backgroundColor: codeBackground, borderBottomColor: borderColor },
              ]}
            >
              {block.headers.map((cell, colIndex) => (
                <View
                  key={`th-${colIndex}`}
                  style={[
                    styles.tableCell,
                    colIndex > 0 ? { borderLeftColor: borderColor, borderLeftWidth: StyleSheet.hairlineWidth } : null,
                  ]}
                >
                  <InlineText
                    boldWeight="700"
                    codeBackground={codeBackground}
                    codeColor={codeColor}
                    color={textColor}
                    segments={cell}
                  />
                </View>
              ))}
            </View>
            {block.rows.map((row, rowIndex) => (
              <View
                key={`tr-${rowIndex}`}
                style={[
                  styles.tableRow,
                  { borderTopColor: borderColor, borderTopWidth: StyleSheet.hairlineWidth },
                ]}
              >
                {row.map((cell, colIndex) => (
                  <View
                    key={`td-${rowIndex}-${colIndex}`}
                    style={[
                      styles.tableCell,
                      colIndex > 0 ? { borderLeftColor: borderColor, borderLeftWidth: StyleSheet.hairlineWidth } : null,
                    ]}
                  >
                    <InlineText
                      boldWeight="600"
                      codeBackground={codeBackground}
                      codeColor={codeColor}
                      color={textColor}
                      segments={cell}
                    />
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    default:
      return null;
  }
}

/**
 * 轻量 Markdown 渲染：标题、段落、列表、引用、行内强调和围栏代码块。
 * 不依赖 WebView 或第三方 Markdown 包。
 */
export function MarkdownText({ content }: MarkdownTextProps) {
  const theme = useColorTheme();
  const blocks = parseMarkdown(content);

  return (
    <View style={styles.container}>
      {blocks.map((block) => (
        <Block
          block={block}
          borderColor={theme.colors.separator}
          codeBackground={theme.colors.codeBg}
          codeColor={theme.colors.text}
          key={block.key}
          secondaryColor={theme.colors.textSecondary}
          textColor={theme.colors.aiBubbleText}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 13,
  },
  heading1: {
    ...typography.title2,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  heading2: {
    fontSize: 19,
    fontWeight: '600',
    lineHeight: 26,
    marginTop: spacing.xs,
  },
  heading3: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 24,
    marginTop: spacing.xs,
  },
  list: {
    gap: spacing.xs,
  },
  listRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  bullet: {
    fontSize: 16,
    fontWeight: '400',
    lineHeight: 24.5,
    textAlign: 'center',
    width: 12,
  },
  marker: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 24.5,
    minWidth: 20,
  },
  listContent: {
    flex: 1,
  },
  quote: {
    borderLeftWidth: 3,
    paddingLeft: spacing.md,
  },
  codeBlock: {
    borderRadius: 10,
    gap: spacing.xs,
    padding: spacing.md,
  },
  codeLanguage: {
    ...typography.caption,
    textTransform: 'uppercase',
  },
  codeScroll: {
    flexGrow: 0,
  },
  codeText: {
    fontFamily: MONOSPACE_FONT,
    fontSize: 13.5,
    lineHeight: 20,
  },
  tableWrap: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexGrow: 0,
  },
  tableRow: {
    flexDirection: 'row',
  },
  tableHeaderRow: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tableCell: {
    minWidth: 88,
    maxWidth: 200,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
});
