create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('daily-order-email', '0 6 * * *', $$
  select net.http_post(url := 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/order-email');
$$);
