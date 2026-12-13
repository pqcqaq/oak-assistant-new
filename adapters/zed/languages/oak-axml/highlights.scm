;; XML syntax is provided by tree-sitter-grammars/tree-sitter-xml.
(STag (Name) @tag)
(ETag (Name) @tag)
(EmptyElemTag (Name) @tag)
(Attribute (Name) @attribute)
(Attribute (AttValue) @string)
(Comment) @comment
(EntityRef) @constant
(CharRef) @constant
