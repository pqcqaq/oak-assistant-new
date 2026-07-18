'use strict';

const { t } = require('../i18n');

const PRIVATE_USE_START = 0xe000;
const PRIVATE_USE_END = 0xf8ff;

function findUnusedPlaceholder(source) {
    for (let codePoint = PRIVATE_USE_START; codePoint <= PRIVATE_USE_END; codePoint += 1) {
        const candidate = String.fromCharCode(codePoint);
        if (!source.includes(candidate)) {
            return candidate;
        }
    }

    throw new Error(t('error.placeholderUnavailable'));
}

function maskRawExpressionLessThan(source) {
    const text = String(source || '');
    if (!/\{\{[\s\S]*?<[\s\S]*?\}\}/u.test(text)) {
        return {
            source: text,
            restore(value) {
                return String(value || '');
            },
        };
    }

    const placeholder = findUnusedPlaceholder(text);
    const maskedSource = text.replace(/\{\{[\s\S]*?\}\}/gu, (expression) =>
        expression.replace(/</g, placeholder)
    );

    return {
        source: maskedSource,
        restore(value) {
            return String(value || '').replaceAll(placeholder, '<');
        },
    };
}

module.exports = {
    maskRawExpressionLessThan,
};
