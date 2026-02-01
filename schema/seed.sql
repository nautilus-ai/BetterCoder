-- Seed data for testing and development

-- Sample repository
INSERT OR IGNORE INTO repos (repo_id, root_path, origin_url, last_indexed_commit) VALUES
('test_repo_001', '/tmp/test-repo', 'https://github.com/example/test-repo.git', 'abc123def456');

-- Sample files
INSERT OR IGNORE INTO files (file_id, repo_id, path, commit_hash, language, content_hash) VALUES
(1, 'test_repo_001', 'src/Main.java', 'abc123def456', 'java', 'hash001'),
(2, 'test_repo_001', 'src/Utils.java', 'abc123def456', 'java', 'hash002'),
(3, 'test_repo_001', 'src/main.py', 'abc123def456', 'python', 'hash003');

-- Sample symbols
INSERT OR IGNORE INTO symbols (symbol_id, file_id, repo_id, name, qualified_name, kind, start_line, end_line) VALUES
(1, 1, 'test_repo_001', 'Main', 'com.example.Main', 'class', 1, 50),
(2, 1, 'test_repo_001', 'main', 'com.example.Main.main', 'method', 10, 20),
(3, 2, 'test_repo_001', 'Utils', 'com.example.Utils', 'class', 1, 100),
(4, 2, 'test_repo_001', 'helper', 'com.example.Utils.helper', 'method', 20, 30);

-- Sample edges
INSERT OR IGNORE INTO edges (repo_id, from_symbol_id, to_symbol_id, from_file_id, to_file_id, edge_type) VALUES
('test_repo_001', 2, 4, 1, 2, 'call'),
('test_repo_001', NULL, NULL, 1, 2, 'import');

-- Sample memory
INSERT OR IGNORE INTO memories (repo_id, commit_hash, type, content, file_refs) VALUES
('test_repo_001', 'abc123def456', 'decision', 'Decided to use Utils.helper for data processing', '["src/Main.java", "src/Utils.java"]');
