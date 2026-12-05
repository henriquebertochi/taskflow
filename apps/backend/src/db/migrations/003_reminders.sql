ALTER TABLE users
  ADD COLUMN reminders_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN reminder_days INTEGER NOT NULL DEFAULT 1 CHECK (reminder_days IN (1, 3));

CREATE TABLE reminder_deliveries (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_on DATE NOT NULL,
  PRIMARY KEY (user_id, sent_on)
);

CREATE TABLE reminder_tasks (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  due_date DATE NOT NULL,
  PRIMARY KEY (task_id, due_date)
);

CREATE INDEX tasks_assignee_due_idx ON tasks(assignee_id, due_date) WHERE status <> 'done';
